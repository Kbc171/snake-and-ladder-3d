param(
  [int]$Port = 80,
  [int]$SecondaryPort = 8080,
  [string]$RootDir = (Split-Path -Parent $PSScriptRoot),
  [switch]$EnableDns,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$csharpSource = @"
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

public class HotspotGameServer
{
    private readonly string _rootDir;
    private readonly int _port;
    private readonly int _secondaryPort;
    private TcpListener _listener;
    private TcpListener _secondaryListener;
    private UdpClient _dnsServer;
    private volatile bool _running;
    private int _nextClientId = 1;

    private class WsClient
    {
        public int Id;
        public TcpClient Tcp;
        public NetworkStream Stream;
        public readonly object SendLock = new object();
        public bool IsHost;
    }

    private readonly ConcurrentDictionary<int, WsClient> _clients = new ConcurrentDictionary<int, WsClient>();

    private static readonly HashSet<string> CaptivePaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "/connecttest.txt",
        "/ncsi.txt",
        "/redirect",
        "/generate_204",
        "/gen_204",
        "/hotspot-detect.html",
        "/library/test/success.html",
        "/canonical.html",
        "/success.txt",
        "/kindle-wifi/wifistub.html",
        "/fwlink"
    };

    public HotspotGameServer(string rootDir, int port, int secondaryPort)
    {
        _rootDir = Path.GetFullPath(rootDir);
        _port = port;
        _secondaryPort = secondaryPort;
    }

    public int Port { get { return _port; } }

    public static List<string> GetLocalIPv4s()
    {
        var result = new List<string>();
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                var props = ni.GetIPProperties();
                foreach (var ua in props.UnicastAddresses)
                {
                    if (ua.Address.AddressFamily == AddressFamily.InterNetwork)
                    {
                        string ip = ua.Address.ToString();
                        if (!ip.StartsWith("127.") && !ip.StartsWith("169.254."))
                        {
                            result.Add(ip);
                        }
                    }
                }
            }
        }
        catch { }

        result.Sort((a, b) =>
        {
            bool aHot = a.StartsWith("192.168.137.");
            bool bHot = b.StartsWith("192.168.137.");
            if (aHot && !bHot) return -1;
            if (!aHot && bHot) return 1;
            return string.Compare(a, b, StringComparison.Ordinal);
        });
        return result;
    }

    public static string GetPreferredJoinHost()
    {
        var ips = GetLocalIPv4s();
        if (ips.Count > 0) return ips[0];
        return "192.168.137.1";
    }

    public void Start()
    {
        _listener = new TcpListener(IPAddress.Any, _port);
        _listener.Start();
        _running = true;
        ThreadPool.QueueUserWorkItem(_ => AcceptLoop(_listener));

        if (_secondaryPort > 0 && _secondaryPort != _port)
        {
            try
            {
                _secondaryListener = new TcpListener(IPAddress.Any, _secondaryPort);
                _secondaryListener.Start();
                ThreadPool.QueueUserWorkItem(_ => AcceptLoop(_secondaryListener));
            }
            catch { _secondaryListener = null; }
        }
    }

    public bool TryStartCaptiveDns()
    {
        try
        {
            _dnsServer = new UdpClient(53);
            ThreadPool.QueueUserWorkItem(_ => DnsLoop());
            return true;
        }
        catch
        {
            _dnsServer = null;
            return false;
        }
    }

    public void Stop()
    {
        _running = false;
        try { if (_listener != null) _listener.Stop(); } catch { }
        try { if (_secondaryListener != null) _secondaryListener.Stop(); } catch { }
        try { if (_dnsServer != null) _dnsServer.Close(); } catch { }
        foreach (var kv in _clients)
        {
            try { kv.Value.Tcp.Close(); } catch { }
        }
        _clients.Clear();
    }

    private void AcceptLoop(TcpListener listener)
    {
        while (_running)
        {
            try
            {
                var tcp = listener.AcceptTcpClient();
                tcp.NoDelay = true;
                ThreadPool.QueueUserWorkItem(_ => HandleConnection(tcp));
            }
            catch
            {
                if (!_running) break;
            }
        }
    }

    private void DnsLoop()
    {
        IPEndPoint remote = new IPEndPoint(IPAddress.Any, 0);
        while (_running && _dnsServer != null)
        {
            try
            {
                byte[] query = _dnsServer.Receive(ref remote);
                if (query == null || query.Length < 12) continue;

                string targetIp = GetPreferredJoinHost();
                byte[] ipBytes = IPAddress.Parse(targetIp).GetAddressBytes();

                // Build minimal DNS A-record response pointing any domain to our hotspot host IP
                int qEnd = 12;
                while (qEnd < query.Length && query[qEnd] != 0)
                {
                    qEnd += query[qEnd] + 1;
                }
                if (qEnd + 5 > query.Length) continue;
                int questionLen = (qEnd + 5) - 12;

                byte[] resp = new byte[12 + questionLen + 16];
                // Transaction ID
                resp[0] = query[0];
                resp[1] = query[1];
                // Flags: Standard response, No error
                resp[2] = 0x81;
                resp[3] = 0x80;
                // QDCOUNT = 1, ANCOUNT = 1
                resp[4] = 0x00; resp[5] = 0x01;
                resp[6] = 0x00; resp[7] = 0x01;
                // Copy question
                Buffer.BlockCopy(query, 12, resp, 12, questionLen);

                int aOff = 12 + questionLen;
                // Pointer to QNAME at offset 12 (0xC00C)
                resp[aOff++] = 0xC0; resp[aOff++] = 0x0C;
                // TYPE A (1), CLASS IN (1)
                resp[aOff++] = 0x00; resp[aOff++] = 0x01;
                resp[aOff++] = 0x00; resp[aOff++] = 0x01;
                // TTL = 15s
                resp[aOff++] = 0x00; resp[aOff++] = 0x00; resp[aOff++] = 0x00; resp[aOff++] = 0x0F;
                // RDLENGTH = 4
                resp[aOff++] = 0x00; resp[aOff++] = 0x04;
                // RDATA = IPv4 bytes
                resp[aOff++] = ipBytes[0];
                resp[aOff++] = ipBytes[1];
                resp[aOff++] = ipBytes[2];
                resp[aOff++] = ipBytes[3];

                _dnsServer.Send(resp, resp.Length, remote);
            }
            catch
            {
                if (!_running) break;
            }
        }
    }

    private static bool IsLocalHostHeader(string hostVal)
    {
        if (string.IsNullOrEmpty(hostVal)) return true;
        int col = hostVal.IndexOf(':');
        string hostOnly = col >= 0 ? hostVal.Substring(0, col) : hostVal;
        if (hostOnly.Equals("localhost", StringComparison.OrdinalIgnoreCase)) return true;
        if (hostOnly.EndsWith(".local", StringComparison.OrdinalIgnoreCase)) return true;
        IPAddress addr;
        if (IPAddress.TryParse(hostOnly, out addr)) return true;
        return false;
    }

    private void HandleConnection(TcpClient tcp)
    {
        NetworkStream stream = null;
        WsClient wsClient = null;
        try
        {
            stream = tcp.GetStream();
            string headerText = ReadHttpHeaders(stream);
            if (string.IsNullOrEmpty(headerText))
            {
                tcp.Close();
                return;
            }

            string[] lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.None);
            string[] reqParts = lines[0].Split(' ');
            if (reqParts.Length < 2) { tcp.Close(); return; }

            string method = reqParts[0].ToUpperInvariant();
            string rawPath = reqParts[1];
            int qIdx = rawPath.IndexOf('?');
            string path = qIdx >= 0 ? rawPath.Substring(0, qIdx) : rawPath;

            var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 1; i < lines.Length; i++)
            {
                int col = lines[i].IndexOf(':');
                if (col > 0)
                {
                    string k = lines[i].Substring(0, col).Trim();
                    string v = lines[i].Substring(col + 1).Trim();
                    headers[k] = v;
                }
            }

            string upgradeVal;
            if (path == "/ws" && headers.TryGetValue("Upgrade", out upgradeVal) &&
                upgradeVal.IndexOf("websocket", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                string wsKey;
                if (!headers.TryGetValue("Sec-WebSocket-Key", out wsKey)) { tcp.Close(); return; }

                string acceptKey = ComputeWebSocketAccept(wsKey);
                string handshake =
                    "HTTP/1.1 101 Switching Protocols\r\n" +
                    "Upgrade: websocket\r\n" +
                    "Connection: Upgrade\r\n" +
                    "Sec-WebSocket-Accept: " + acceptKey + "\r\n\r\n";
                byte[] hsBytes = Encoding.ASCII.GetBytes(handshake);
                stream.Write(hsBytes, 0, hsBytes.Length);

                int cid = Interlocked.Increment(ref _nextClientId);
                wsClient = new WsClient { Id = cid, Tcp = tcp, Stream = stream, IsHost = false };
                _clients[cid] = wsClient;

                SendWsText(wsClient, "{\"type\":\"welcome\",\"clientId\":" + cid + "}");
                WebSocketLoop(wsClient);
            }
            else if (path == "/api/info")
            {
                var ips = GetLocalIPv4s();
                string hostName = Environment.MachineName;
                var sb = new StringBuilder();
                sb.Append("{\"port\":").Append(_port).Append(",\"hostName\":\"").Append(hostName).Append("\",\"ips\":[");
                for (int i = 0; i < ips.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    sb.Append("\"").Append(ips[i]).Append("\"");
                }
                sb.Append("]}");
                WriteHttpResponse(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()), method == "HEAD");
                tcp.Close();
            }
            else
            {
                // Captive portal probe or intercepted foreign domain -> 302 redirect straight into Join Match
                string hostHdr = null;
                headers.TryGetValue("Host", out hostHdr);
                if (CaptivePaths.Contains(path) || !IsLocalHostHeader(hostHdr))
                {
                    string joinBase = "http://" + GetPreferredJoinHost() + (_port == 80 ? "" : ":" + _port) + "/?mode=join";
                    WriteCaptiveRedirect(stream, joinBase, method == "HEAD");
                    tcp.Close();
                    return;
                }

                ServeStaticFile(stream, path, method == "HEAD");
                tcp.Close();
            }
        }
        catch
        {
            try { tcp.Close(); } catch { }
        }
        finally
        {
            if (wsClient != null)
            {
                WsClient removed;
                _clients.TryRemove(wsClient.Id, out removed);
                NotifyHostsPeerLeft(wsClient.Id);
            }
        }
    }

    private void WriteCaptiveRedirect(NetworkStream stream, string targetUrl, bool headOnly)
    {
        string bodyHtml =
            "<!DOCTYPE html><html><head><meta http-equiv=\"refresh\" content=\"0;url=" + targetUrl + "\">" +
            "<title>Join Snakes &amp; Ladders 3D</title></head>" +
            "<body style=\"font-family:sans-serif;text-align:center;padding:40px;\">" +
            "<h2>Snakes &amp; Ladders 3D</h2>" +
            "<p><a href=\"" + targetUrl + "\">Tap here to join the game</a></p></body></html>";
        byte[] body = Encoding.UTF8.GetBytes(bodyHtml);
        string hdr =
            "HTTP/1.1 302 Found\r\n" +
            "Location: " + targetUrl + "\r\n" +
            "Content-Type: text/html; charset=utf-8\r\n" +
            "Content-Length: " + body.Length + "\r\n" +
            "Cache-Control: no-store, no-cache, must-revalidate, max-age=0\r\n" +
            "Pragma: no-cache\r\n" +
            "Expires: 0\r\n" +
            "Connection: close\r\n\r\n";
        byte[] hdrBytes = Encoding.ASCII.GetBytes(hdr);
        stream.Write(hdrBytes, 0, hdrBytes.Length);
        if (!headOnly) stream.Write(body, 0, body.Length);
    }

    private string ReadHttpHeaders(NetworkStream stream)
    {
        var buf = new byte[8192];
        int total = 0;
        stream.ReadTimeout = 5000;
        while (total < buf.Length)
        {
            int n = stream.Read(buf, total, buf.Length - total);
            if (n <= 0) break;
            total += n;
            string s = Encoding.ASCII.GetString(buf, 0, total);
            int idx = s.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            if (idx >= 0)
            {
                stream.ReadTimeout = Timeout.Infinite;
                return s.Substring(0, idx);
            }
        }
        return null;
    }

    private void ServeStaticFile(NetworkStream stream, string urlPath, bool headOnly)
    {
        string rel = Uri.UnescapeDataString(urlPath).TrimStart('/');
        if (string.IsNullOrEmpty(rel)) rel = "index.html";
        rel = rel.Replace('/', Path.DirectorySeparatorChar);

        string fullPath = Path.GetFullPath(Path.Combine(_rootDir, rel));
        if (!fullPath.StartsWith(_rootDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
        {
            byte[] nf = Encoding.UTF8.GetBytes("404 Not Found");
            WriteHttpResponse(stream, "404 Not Found", "text/plain", nf, headOnly);
            return;
        }

        byte[] data = File.ReadAllBytes(fullPath);
        WriteHttpResponse(stream, "200 OK", GetMimeType(fullPath), data, headOnly);
    }

    private void WriteHttpResponse(NetworkStream stream, string status, string contentType, byte[] body, bool headOnly)
    {
        string hdr =
            "HTTP/1.1 " + status + "\r\n" +
            "Content-Type: " + contentType + "\r\n" +
            "Content-Length: " + body.Length + "\r\n" +
            "Cache-Control: no-cache\r\n" +
            "Connection: close\r\n\r\n";
        byte[] hdrBytes = Encoding.ASCII.GetBytes(hdr);
        stream.Write(hdrBytes, 0, hdrBytes.Length);
        if (!headOnly) stream.Write(body, 0, body.Length);
    }

    private string GetMimeType(string path)
    {
        string ext = Path.GetExtension(path).ToLowerInvariant();
        switch (ext)
        {
            case ".html": return "text/html; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".js": return "application/javascript; charset=utf-8";
            case ".json": return "application/json; charset=utf-8";
            case ".svg": return "image/svg+xml";
            case ".png": return "image/png";
            default: return "application/octet-stream";
        }
    }

    private static string ComputeWebSocketAccept(string key)
    {
        string concat = key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
        using (var sha1 = SHA1.Create())
        {
            byte[] hash = sha1.ComputeHash(Encoding.ASCII.GetBytes(concat));
            return Convert.ToBase64String(hash);
        }
    }

    private void WebSocketLoop(WsClient client)
    {
        while (_running && client.Tcp.Connected)
        {
            int b1 = client.Stream.ReadByte();
            if (b1 < 0) break;
            int b2 = client.Stream.ReadByte();
            if (b2 < 0) break;

            int opcode = b1 & 0x0F;
            bool masked = (b2 & 0x80) != 0;
            long len = b2 & 0x7F;

            if (len == 126)
            {
                byte[] ext = ReadExact(client.Stream, 2);
                if (ext == null) break;
                len = (ext[0] << 8) | ext[1];
            }
            else if (len == 127)
            {
                byte[] ext = ReadExact(client.Stream, 8);
                if (ext == null) break;
                len = 0;
                for (int i = 0; i < 8; i++) len = (len << 8) | ext[i];
            }

            byte[] maskKey = masked ? ReadExact(client.Stream, 4) : null;
            if (masked && maskKey == null) break;
            if (len > 1048576) break;

            byte[] payload = ReadExact(client.Stream, (int)len);
            if (payload == null) break;

            if (masked)
            {
                for (int i = 0; i < payload.Length; i++)
                {
                    payload[i] = (byte)(payload[i] ^ maskKey[i % 4]);
                }
            }

            if (opcode == 0x8)
            {
                break;
            }
            else if (opcode == 0x9)
            {
                SendWsFrame(client, 0xA, payload);
            }
            else if (opcode == 0x1)
            {
                string msg = Encoding.UTF8.GetString(payload);
                HandleWsMessage(client, msg);
            }
        }
    }

    private void HandleWsMessage(WsClient sender, string json)
    {
        if (json.Contains("\"type\":\"register_host\""))
        {
            sender.IsHost = true;
            SendWsText(sender, "{\"type\":\"host_registered\",\"clientId\":" + sender.Id + "}");
            return;
        }

        if (sender.IsHost)
        {
            foreach (var kv in _clients)
            {
                if (kv.Value.Id != sender.Id)
                {
                    SendWsText(kv.Value, json);
                }
            }
        }
        else
        {
            string wrapped = json.Trim();
            if (wrapped.StartsWith("{"))
            {
                wrapped = "{\"senderId\":" + sender.Id + "," + wrapped.Substring(1);
            }
            foreach (var kv in _clients)
            {
                if (kv.Value.IsHost)
                {
                    SendWsText(kv.Value, wrapped);
                }
            }
        }
    }

    private void NotifyHostsPeerLeft(int leftId)
    {
        string msg = "{\"type\":\"peer_left\",\"clientId\":" + leftId + "}";
        foreach (var kv in _clients)
        {
            if (kv.Value.IsHost)
            {
                SendWsText(kv.Value, msg);
            }
        }
    }

    private void SendWsText(WsClient client, string text)
    {
        SendWsFrame(client, 0x1, Encoding.UTF8.GetBytes(text));
    }

    private void SendWsFrame(WsClient client, byte opcode, byte[] payload)
    {
        try
        {
            lock (client.SendLock)
            {
                if (!client.Tcp.Connected) return;
                int len = payload.Length;
                byte[] header;
                if (len <= 125)
                {
                    header = new byte[] { (byte)(0x80 | opcode), (byte)len };
                }
                else if (len <= 65535)
                {
                    header = new byte[] { (byte)(0x80 | opcode), 126, (byte)((len >> 8) & 0xFF), (byte)(len & 0xFF) };
                }
                else
                {
                    header = new byte[10];
                    header[0] = (byte)(0x80 | opcode);
                    header[1] = 127;
                    long l = len;
                    for (int i = 9; i >= 2; i--)
                    {
                        header[i] = (byte)(l & 0xFF);
                        l >>= 8;
                    }
                }
                client.Stream.Write(header, 0, header.Length);
                if (len > 0) client.Stream.Write(payload, 0, len);
            }
        }
        catch { }
    }

    private static byte[] ReadExact(NetworkStream stream, int count)
    {
        byte[] buf = new byte[count];
        int offset = 0;
        while (offset < count)
        {
            int n = stream.Read(buf, offset, count - offset);
            if (n <= 0) return null;
            offset += n;
        }
        return buf;
    }
}
"@

Add-Type -TypeDefinition $csharpSource -Language CSharp

$server = $null
$boundPort = $Port
foreach ($tryPort in @($Port, 8080, 8081)) {
    try {
        $sec = if ($tryPort -eq 80) { $SecondaryPort } else { 0 }
        $s = New-Object HotspotGameServer($RootDir, $tryPort, $sec)
        $s.Start()
        $server = $s
        $boundPort = $tryPort
        break
    } catch {
        Write-Host "Port $tryPort unavailable, trying next..." -ForegroundColor Yellow
    }
}

if (-not $server) {
    Write-Host "Failed to start server." -ForegroundColor Red
    exit 1
}

$dnsActive = $false
if ($EnableDns) {
    $dnsActive = $server.TryStartCaptiveDns()
}

$portSuffix = if ($boundPort -eq 80) { "" } else { ":$boundPort" }
$ips = [HotspotGameServer]::GetLocalIPv4s()

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Yellow
Write-Host "  SNAKES & LADDERS 3D - CAPTIVE & HOTSPOT SERVER" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Yellow
Write-Host "  Host URL (This PC):  http://localhost$portSuffix/?mode=host" -ForegroundColor Cyan
if ($ips.Count -gt 0) {
    foreach ($ip in $ips) {
        $tag = if ($ip -like "192.168.137.*") { " [HOTSPOT]" } else { " [LAN]" }
        Write-Host "  Join URL$tag :   http://$ip$portSuffix" -ForegroundColor Green
    }
} else {
    Write-Host "  Turn ON Windows Mobile Hotspot, then share http://192.168.137.1$portSuffix" -ForegroundColor Yellow
}
Write-Host "  Captive HTTP Probes: Active on port $boundPort" -ForegroundColor Cyan
if ($EnableDns) {
    if ($dnsActive) {
        Write-Host "  Captive DNS (UDP 53): ACTIVE (auto-redirects domains)" -ForegroundColor Green
    } else {
        Write-Host "  Captive DNS (UDP 53): Port 53 held by Windows Hotspot ICS" -ForegroundColor Yellow
    }
}
Write-Host "==========================================================" -ForegroundColor Yellow
Write-Host "  Keep this window open while playing. Press Ctrl+C to stop." -ForegroundColor Gray
Write-Host ""

if (-not $NoBrowser) {
    Start-Process "http://localhost$portSuffix/?mode=host"
}

try {
    while ($true) {
        Start-Sleep -Seconds 1
    }
} finally {
    $server.Stop()
}
