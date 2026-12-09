/**
 * Game State Machine, Classic & Hotspot Lobby (1-8 Players),
 * AI Opponents, and Synchronized Monopoly-Style Falling Dice.
 */
(function (global) {
  const { BOARD_PRESETS, TOKEN_TYPES, PLAYER_COLORS } = global.BoardData;

  class SnakesAndLaddersGame {
    constructor() {
      this.scene3d = new global.Scene3D(document.getElementById('canvas-container'));
      this.sound = global.SoundFX;
      this.net = global.HotspotNet;

      // Mode: 'local' | 'host' | 'join'
      this.gameMode = 'local';
      this.joinTokenType = TOKEN_TYPES[1].id;
      this.joinedLobbyPlayers = [];

      // Setup State (defaults to 2 players: 1 Human vs 1 AI)
      this.setupCount = 2;
      this.playerConfigs = this._createDefaultConfigs();
      this.rules = {
        diceCount: 2,
        boardPreset: 'classic',
        exactFinish: 'bounce',
        bonusTurn: 'on'
      };

      // Active Match State
      this.players = [];
      this.ladderMap = {};
      this.snakeMap = {};
      this.currentTurnIdx = 0;
      this.phase = 'setup'; // setup | ready | charging | rolling | moving | gameover
      this.speedMode = 1;

      // Shake & Drop State
      this.charging = false;
      this.chargeStart = 0;
      this.chargeRaf = null;
      this.currentPower = 0.5;
      this.bannerTimer = null;

      this._cacheDom();
      this._bindEvents();
      this._bindNetEvents();
      this._renderSetupPlayers();
      this._initJoinUI();
      this.scene3d.loadBoardPreset(BOARD_PRESETS.classic);
      this.scene3d.setupDice(2);

      this._detectInitialMode();
    }

    _createDefaultConfigs() {
      const list = [];
      for (let i = 0; i < 8; i++) {
        const tok = TOKEN_TYPES[i % TOKEN_TYPES.length];
        list.push({
          name: `Player ${i + 1}`,
          isAI: i > 0,
          clientId: null,
          tokenType: tok.id,
          color: PLAYER_COLORS[i]
        });
      }
      return list;
    }

    _cacheDom() {
      this.dom = {
        setupModal: document.getElementById('setup-modal'),
        victoryModal: document.getElementById('victory-modal'),
        topBar: document.getElementById('top-bar'),
        roster: document.getElementById('player-roster'),
        eventLogWrap: document.getElementById('event-log-wrap'),
        eventLog: document.getElementById('event-log'),
        diceHud: document.getElementById('dice-hud'),
        setupPlayersList: document.getElementById('setup-players-list'),
        countTiles: document.querySelectorAll('.count-tile'),
        btnFillAi: document.getElementById('btn-fill-ai'),
        btnFillHuman: document.getElementById('btn-fill-human'),
        segGroups: document.querySelectorAll('.seg-group'),
        btnStartMatch: document.getElementById('btn-start-match'),
        btnRoll: document.getElementById('btn-roll'),
        turnDot: document.getElementById('turn-dot'),
        turnName: document.getElementById('turn-name'),
        turnHint: document.getElementById('turn-hint'),
        diceResultChip: document.getElementById('dice-result-chip'),
        diceFacesDisplay: document.getElementById('dice-faces-display'),
        diceTotalDisplay: document.getElementById('dice-total-display'),
        actionBanner: document.getElementById('action-banner'),
        actionBannerIcon: document.getElementById('action-banner-icon'),
        actionBannerText: document.getElementById('action-banner-text'),
        actionBannerSub: document.getElementById('action-banner-sub'),
        btnCamReset: document.getElementById('btn-cam-reset'),
        btnCamAuto: document.getElementById('btn-cam-auto'),
        btnSpeed: document.getElementById('btn-speed'),
        btnSound: document.getElementById('btn-sound'),
        btnNewGame: document.getElementById('btn-new-game'),
        btnRematch: document.getElementById('btn-rematch'),
        btnVictorySetup: document.getElementById('btn-victory-setup'),
        victoryTitle: document.getElementById('victory-title'),
        victorySubtitle: document.getElementById('victory-subtitle'),
        victoryStats: document.getElementById('victory-stats'),
        subtitle: document.getElementById('game-mode-subtitle'),
        // Hotspot UI
        tabLocal: document.getElementById('tab-local'),
        tabHost: document.getElementById('tab-host'),
        tabJoin: document.getElementById('tab-join'),
        hostLocalBody: document.getElementById('host-local-body'),
        joinBody: document.getElementById('join-body'),
        classicFooter: document.getElementById('classic-footer'),
        hotspotBanner: document.getElementById('hotspot-banner'),
        hotspotStatusText: document.getElementById('hotspot-status-text'),
        hotspotUrls: document.getElementById('hotspot-urls'),
        btnRefreshIps: document.getElementById('btn-refresh-ips'),
        joinTokenBtn: document.getElementById('join-token-btn'),
        joinTokenLabel: document.getElementById('join-token-label'),
        joinNameInput: document.getElementById('join-name-input'),
        btnSendJoin: document.getElementById('btn-send-join'),
        joinConnStatus: document.getElementById('join-conn-status'),
        joinConnSub: document.getElementById('join-conn-sub'),
        joinLobbyList: document.getElementById('join-lobby-list'),
        joinWaitLabel: document.getElementById('join-wait-label')
      };
    }

    _detectInitialMode() {
      const params = new URLSearchParams(location.search);
      const qMode = params.get('mode');
      const isRemoteHost = this.net.isHostedOverHttp() &&
        location.hostname !== 'localhost' &&
        location.hostname !== '127.0.0.1';

      if (qMode === 'host') {
        this._switchMode('host');
      } else if (qMode === 'join' || isRemoteHost) {
        this._switchMode('join');
      } else {
        this._switchMode('local');
      }
    }

    _switchMode(mode) {
      this.gameMode = mode;
      this.dom.tabLocal.classList.toggle('active', mode === 'local');
      this.dom.tabHost.classList.toggle('active', mode === 'host');
      this.dom.tabJoin.classList.toggle('active', mode === 'join');

      if (mode === 'join') {
        this.dom.hostLocalBody.classList.add('hidden');
        this.dom.classicFooter.classList.add('hidden');
        this.dom.joinBody.classList.remove('hidden');
        this.net.connect('join');
      } else {
        this.dom.joinBody.classList.add('hidden');
        this.dom.hostLocalBody.classList.remove('hidden');
        this.dom.classicFooter.classList.remove('hidden');

        if (mode === 'host') {
          this.dom.hotspotBanner.classList.remove('hidden');
          this.net.connect('host');
          this._refreshHostIps();
        } else {
          this.dom.hotspotBanner.classList.add('hidden');
          this.net.disconnect();
          this.playerConfigs.forEach((c) => { c.clientId = null; });
          this._renderSetupPlayers();
        }
      }
    }

    async _refreshHostIps() {
      if (!this.net.isHostedOverHttp()) {
        this.dom.hotspotStatusText.textContent = 'Server not running yet!';
        this.dom.hotspotUrls.innerHTML = `
          <div class="hotspot-url-row">
            <span>To host over your Hotspot, double-click <strong>START_HOTSPOT_GAME.bat</strong> inside the <em>Snake and ladder</em> folder.</span>
          </div>
        `;
        return;
      }

      const info = await this.net.fetchServerInfo();
      if (!info) return;

      this.dom.hotspotStatusText.textContent = 'Turn ON Windows Mobile Hotspot, then friends open any of these links (no port needed on Port 80):';
      const portSuffix = info.port === 80 ? '' : `:${info.port}`;
      const entries = [];
      if (info.ips && info.ips.length > 0) {
        info.ips.forEach((ip) => {
          entries.push({
            tag: ip.startsWith('192.168.137.') ? 'HOTSPOT' : 'WI-FI / LAN',
            url: `http://${ip}${portSuffix}`
          });
        });
      } else {
        entries.push({ tag: 'HOTSPOT', url: `http://192.168.137.1${portSuffix}` });
      }
      if (info.hostName) {
        entries.push({
          tag: 'PC NAME',
          url: `http://${info.hostName.toLowerCase()}.local${portSuffix}`
        });
      }

      this.dom.hotspotUrls.innerHTML = entries
        .map((e) => `
          <div class="hotspot-url-row">
            <div>
              <span class="hotspot-tag">${e.tag}</span>
              <span class="hotspot-url-code">${e.url}</span>
            </div>
            <button type="button" class="pill-choice copy-ip-btn" data-copy="${e.url}">📋 Copy</button>
          </div>
        `)
        .join('');

      this.dom.hotspotUrls.querySelectorAll('[data-copy]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playClick();
          const txt = btn.getAttribute('data-copy');
          if (navigator.clipboard) {
            navigator.clipboard.writeText(txt).catch(() => {});
          }
          btn.textContent = '✓ Copied!';
          setTimeout(() => { btn.textContent = '📋 Copy'; }, 1500);
        });
      });
    }

    _initJoinUI() {
      const tok = TOKEN_TYPES.find((t) => t.id === this.joinTokenType) || TOKEN_TYPES[1];
      this.dom.joinTokenBtn.innerHTML = tok.svg;
      this.dom.joinTokenLabel.textContent = tok.label;

      this.dom.joinTokenBtn.addEventListener('click', () => {
        this.sound.playClick();
        const cur = TOKEN_TYPES.findIndex((t) => t.id === this.joinTokenType);
        const next = TOKEN_TYPES[(cur + 1) % TOKEN_TYPES.length];
        this.joinTokenType = next.id;
        this.dom.joinTokenBtn.innerHTML = next.svg;
        this.dom.joinTokenLabel.textContent = next.label;
      });

      this.dom.btnSendJoin.addEventListener('click', () => {
        this.sound.playClick();
        const name = this.dom.joinNameInput.value.trim() || 'Guest';
        this.net.send({
          type: 'join_request',
          name,
          tokenType: this.joinTokenType
        });
        this.dom.btnSendJoin.textContent = '✓ JOINED';
        this.dom.joinWaitLabel.textContent = 'Joined! Waiting for Host to start...';
      });
    }

    _bindNetEvents() {
      this.net.onStatusChange = (ok, text) => {
        if (this.gameMode === 'join') {
          this.dom.joinConnStatus.textContent = ok ? '📱 Connected to Host' : '⚠️ Not Connected';
          this.dom.joinConnSub.textContent = text;
          this.dom.btnSendJoin.disabled = !ok;
        }
      };

      // Host streams falling dice physics poses at ~30fps
      this.scene3d.onDicePoseFrame = (poses) => {
        if (this.gameMode === 'host' && this.net.connected) {
          this.net.send({ type: 'dice_poses', poses });
        }
      };

      this.net.onMessage = (msg) => {
        if (this.gameMode === 'host') {
          this._handleHostNetMessage(msg);
        } else if (this.gameMode === 'join') {
          this._handleJoinNetMessage(msg);
        }
      };
    }

    _handleHostNetMessage(msg) {
      if (msg.type === 'host_registered') {
        this.playerConfigs[0].clientId = msg.clientId;
        this._broadcastLobbyState();
      } else if (msg.type === 'join_request') {
        const sid = msg.senderId;
        if (!sid) return;
        let slotIdx = this.playerConfigs.findIndex((c) => c.clientId === sid);
        if (slotIdx < 0) {
          // Find first slot not owned by host or another remote player
          slotIdx = this.playerConfigs.findIndex((c, i) => i > 0 && !c.clientId);
          if (slotIdx < 0) return; // Room full (8 max)
        }
        if (slotIdx + 1 > this.setupCount) {
          this.setupCount = slotIdx + 1;
          this.dom.countTiles.forEach((t) => {
            t.classList.toggle('active', Number(t.dataset.count) === this.setupCount);
          });
        }
        const cfg = this.playerConfigs[slotIdx];
        cfg.clientId = sid;
        cfg.isAI = false;
        cfg.name = (msg.name || `Player ${slotIdx + 1}`).slice(0, 14);
        if (msg.tokenType) cfg.tokenType = msg.tokenType;

        this.sound.playBonus();
        this._renderSetupPlayers();
        this._broadcastLobbyState();
      } else if (msg.type === 'peer_left') {
        const leftId = msg.clientId;
        if (this.phase === 'setup') {
          const idx = this.playerConfigs.findIndex((c) => c.clientId === leftId);
          if (idx > 0) {
            this.playerConfigs[idx].clientId = null;
            this.playerConfigs[idx].isAI = true;
            this.playerConfigs[idx].name = `Player ${idx + 1}`;
            this._renderSetupPlayers();
            this._broadcastLobbyState();
          }
        } else {
          // Mid-match disconnect: hand control to AI so match never freezes
          const p = this.players.find((pl) => pl.clientId === leftId);
          if (p) {
            p.clientId = null;
            p.isAI = true;
            this._logEvent(`${p.name} left — AI took over.`, 'bonus');
            this._renderRoster();
            if (this.phase === 'ready' && this.players[this.currentTurnIdx] === p) {
              this._prepareTurn();
            }
          }
        }
      } else if (msg.type === 'net_roll_shake') {
        const cur = this.players[this.currentTurnIdx];
        if (cur && cur.clientId === msg.senderId && this.phase === 'ready') {
          this.phase = 'charging';
          this.scene3d.startDiceCharge();
          this.sound.playDiceShake();
          this.net.send({ type: 'dice_shake' });
        }
      } else if (msg.type === 'net_roll_drop') {
        const cur = this.players[this.currentTurnIdx];
        if (cur && cur.clientId === msg.senderId && (this.phase === 'charging' || this.phase === 'ready')) {
          this._executeDrop(msg.power || 0.6);
        }
      } else if (msg.type === 'rename_player') {
        const p = this.players[msg.playerIdx];
        if (p && p.clientId === msg.senderId) {
          this._applyRename(msg.playerIdx, msg.name);
          this.net.send({ type: 'rename_player', playerIdx: msg.playerIdx, name: p.name });
        }
      }
    }

    _handleJoinNetMessage(msg) {
      if (msg.type === 'lobby_state') {
        this.joinedLobbyPlayers = msg.players || [];
        this.rules = msg.rules || this.rules;
        this._renderJoinLobby();
      } else if (msg.type === 'match_start') {
        this._startMatchAsJoiner(msg.players, msg.rules);
      } else if (msg.type === 'dice_shake') {
        if (this.phase === 'ready' || this.phase === 'charging') {
          this.phase = 'charging';
          this.scene3d.startDiceCharge();
          this.sound.playDiceShake();
        }
      } else if (msg.type === 'dice_poses') {
        this.phase = 'rolling';
        this.dom.btnRoll.disabled = true;
        this.dom.turnHint.textContent = 'Dice Falling...';
        this.scene3d.applyRemoteDicePoses(msg.poses || []);
      } else if (msg.type === 'dice_settled') {
        this.scene3d.stopRemoteDiceSync();
        if (this.phase === 'rolling' || this.phase === 'charging' || this.phase === 'ready') {
          this.phase = 'rolling';
          this._onDiceResolved(msg.values || [1]);
        }
      } else if (msg.type === 'rename_player') {
        this._applyRename(msg.playerIdx, msg.name);
      } else if (msg.type === 'return_to_setup') {
        this.openSetup();
      }
    }

    _broadcastLobbyState() {
      if (this.gameMode !== 'host' || !this.net.connected) return;
      const activeSlots = [];
      for (let i = 0; i < this.setupCount; i++) {
        const c = this.playerConfigs[i];
        activeSlots.push({
          index: i,
          name: c.name,
          isAI: c.isAI,
          clientId: c.clientId,
          tokenType: c.tokenType,
          color: c.color
        });
      }
      this.net.send({ type: 'lobby_state', players: activeSlots, rules: this.rules });
    }

    _renderJoinLobby() {
      this.dom.joinLobbyList.innerHTML = this.joinedLobbyPlayers
        .map((p) => {
          const tok = TOKEN_TYPES.find((t) => t.id === p.tokenType) || TOKEN_TYPES[0];
          const isMe = p.clientId === this.net.clientId;
          const tag = isMe ? ' (You)' : p.clientId ? ' (Online)' : p.isAI ? ' (AI)' : '';
          return `
            <div class="join-lobby-item">
              <div class="join-lobby-dot" style="background:${p.color}">${tok.svg}</div>
              <span>${this._escapeHtml(p.name)}${tag}</span>
            </div>
          `;
        })
        .join('');
    }

    _bindEvents() {
      // Mode tabs
      this.dom.tabLocal.addEventListener('click', () => {
        this.sound.playClick();
        this._switchMode('local');
      });
      this.dom.tabHost.addEventListener('click', () => {
        this.sound.playClick();
        this._switchMode('host');
      });
      this.dom.tabJoin.addEventListener('click', () => {
        this.sound.playClick();
        this._switchMode('join');
      });
      this.dom.btnRefreshIps.addEventListener('click', () => {
        this.sound.playClick();
        this._refreshHostIps();
      });

      // Player count 1..8 tiles
      this.dom.countTiles.forEach((tile) => {
        tile.addEventListener('click', () => {
          this.sound.playClick();
          this.dom.countTiles.forEach((t) => t.classList.remove('active'));
          tile.classList.add('active');
          this.setupCount = Number(tile.dataset.count);
          this._renderSetupPlayers();
          this._broadcastLobbyState();
        });
      });

      // Quick 1-click mode buttons (1P vs AI / Pass & Play)
      this.dom.btnFillAi.addEventListener('click', () => {
        this.sound.playClick();
        this.dom.btnFillAi.classList.add('active');
        this.dom.btnFillHuman.classList.remove('active');
        this.playerConfigs.forEach((cfg, idx) => {
          if (!cfg.clientId) cfg.isAI = idx > 0;
        });
        this._renderSetupPlayers();
        this._broadcastLobbyState();
      });

      this.dom.btnFillHuman.addEventListener('click', () => {
        this.sound.playClick();
        this.dom.btnFillHuman.classList.add('active');
        this.dom.btnFillAi.classList.remove('active');
        this.playerConfigs.forEach((cfg) => { cfg.isAI = false; });
        this._renderSetupPlayers();
        this._broadcastLobbyState();
      });

      // Segmented rule toggle pills
      this.dom.segGroups.forEach((group) => {
        const ruleKey = group.dataset.rule;
        const btns = group.querySelectorAll('.seg-btn');
        btns.forEach((btn) => {
          btn.addEventListener('click', () => {
            this.sound.playClick();
            btns.forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            const val = btn.dataset.val;
            this.rules[ruleKey] = ruleKey === 'diceCount' ? Number(val) : val;
            this._broadcastLobbyState();
          });
        });
      });

      this.dom.btnStartMatch.addEventListener('click', () => {
        this.sound.playClick();
        this.startMatch();
      });
      this.dom.btnRematch.addEventListener('click', () => {
        this.sound.playClick();
        this.startMatch();
      });
      this.dom.btnVictorySetup.addEventListener('click', () => {
        this.sound.playClick();
        if (this.gameMode === 'host') this.net.send({ type: 'return_to_setup' });
        this.openSetup();
      });
      this.dom.btnNewGame.addEventListener('click', () => {
        this.sound.playClick();
        if (this.gameMode === 'host') this.net.send({ type: 'return_to_setup' });
        this.openSetup();
      });

      // Top bar controls
      this.dom.btnCamReset.addEventListener('click', () => {
        this.sound.playClick();
        this.scene3d.setCameraMode('overview');
      });

      this.dom.btnCamAuto.addEventListener('click', () => {
        this.sound.playClick();
        const next = !this.scene3d.autoCamEnabled;
        this.scene3d.setAutoCam(next);
        this.dom.btnCamAuto.classList.toggle('active', next);
        this.dom.btnCamAuto.querySelector('.btn-lbl').textContent = `Auto Cam: ${next ? 'ON' : 'OFF'}`;
      });

      this.dom.btnSpeed.addEventListener('click', () => {
        this.sound.playClick();
        this.speedMode = this.speedMode === 1 ? 2 : 1;
        this.scene3d.setSpeedMultiplier(this.speedMode);
        this.dom.btnSpeed.classList.toggle('active', this.speedMode === 2);
        this.dom.btnSpeed.querySelector('.btn-lbl').textContent = `${this.speedMode}x Speed`;
      });

      this.dom.btnSound.addEventListener('click', () => {
        const next = !this.sound.enabled;
        this.sound.setEnabled(next);
        if (next) this.sound.playClick();
        this.dom.btnSound.classList.toggle('active', next);
        this.dom.btnSound.querySelector('.btn-ico').textContent = next ? '🔊' : '🔇';
      });

      const startShake = (e) => {
        if (e.cancelable) e.preventDefault();
        this._beginHumanShake();
      };
      const releaseDrop = () => {
        this._releaseHumanDrop();
      };

      this.dom.btnRoll.addEventListener('mousedown', startShake);
      this.dom.btnRoll.addEventListener('touchstart', startShake, { passive: false });
      window.addEventListener('mouseup', releaseDrop);
      window.addEventListener('touchend', releaseDrop);

      window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          this._beginHumanShake();
        } else if (e.key === 'r' || e.key === 'R') {
          this.scene3d.setCameraMode('overview');
        } else if (e.key === 'c' || e.key === 'C') {
          this.dom.btnCamAuto.click();
        } else if (e.key === 'm' || e.key === 'M') {
          this.dom.btnSound.click();
        }
      });

      window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') {
          this._releaseHumanDrop();
        }
      });
    }

    _renderSetupPlayers() {
      const list = this.dom.setupPlayersList;
      list.innerHTML = '';

      for (let i = 0; i < this.setupCount; i++) {
        const cfg = this.playerConfigs[i];
        const tokIdx = TOKEN_TYPES.findIndex((t) => t.id === cfg.tokenType);
        const tokMeta = TOKEN_TYPES[tokIdx >= 0 ? tokIdx : 0];

        const card = document.createElement('div');
        card.className = 'p-card';

        const tokBtn = document.createElement('button');
        tokBtn.type = 'button';
        tokBtn.className = 'p-token-btn';
        tokBtn.style.background = cfg.color;
        tokBtn.innerHTML = tokMeta.svg;
        tokBtn.title = 'Click to change figurine';

        const tokLabel = document.createElement('div');
        tokLabel.className = 'p-token-label';
        tokLabel.textContent = tokMeta.label;

        tokBtn.addEventListener('click', () => {
          this.sound.playClick();
          const cur = TOKEN_TYPES.findIndex((t) => t.id === cfg.tokenType);
          const next = TOKEN_TYPES[(cur + 1) % TOKEN_TYPES.length];
          cfg.tokenType = next.id;
          tokBtn.innerHTML = next.svg;
          tokLabel.textContent = next.label;
          this._broadcastLobbyState();
        });

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'p-name-input';
        nameInput.maxLength = 14;
        nameInput.value = cfg.name;
        nameInput.placeholder = `Player ${i + 1}`;
        nameInput.addEventListener('focus', () => nameInput.select());
        nameInput.addEventListener('input', (ev) => {
          cfg.name = ev.target.value;
        });
        nameInput.addEventListener('blur', () => {
          cfg.name = cfg.name.trim() || `Player ${i + 1}`;
          nameInput.value = cfg.name;
          this._broadcastLobbyState();
        });

        const isRemote = !!(cfg.clientId && cfg.clientId !== this.net.clientId);
        const roleBtn = document.createElement('button');
        roleBtn.type = 'button';
        roleBtn.className = `p-role-btn ${isRemote ? 'remote' : cfg.isAI ? 'ai' : ''}`;
        roleBtn.textContent = isRemote ? '📶 Joined' : cfg.isAI ? '🤖 AI Bot' : '👤 Human';
        roleBtn.addEventListener('click', () => {
          if (isRemote) return;
          this.sound.playClick();
          cfg.isAI = !cfg.isAI;
          roleBtn.className = `p-role-btn ${cfg.isAI ? 'ai' : ''}`;
          roleBtn.textContent = cfg.isAI ? '🤖 AI Bot' : '👤 Human';
          this._broadcastLobbyState();
        });

        card.append(tokBtn, tokLabel, nameInput, roleBtn);
        list.appendChild(card);
      }
    }

    openSetup() {
      this.phase = 'setup';
      this.charging = false;
      this.scene3d.stopRemoteDiceSync();
      this.scene3d.clearConfetti();
      this.dom.victoryModal.classList.add('hidden');
      this.dom.setupModal.classList.remove('hidden');
      this.dom.topBar.classList.add('hidden');
      this.dom.roster.classList.add('hidden');
      this.dom.eventLogWrap.classList.add('hidden');
      this.dom.diceHud.classList.add('hidden');
      this.scene3d.setCameraMode('overview');
    }

    startMatch() {
      this.sound.init();
      this.scene3d.clearConfetti();
      this.scene3d.stopRemoteDiceSync();

      const playersPayload = [];
      for (let i = 0; i < this.setupCount; i++) {
        const cfg = this.playerConfigs[i];
        const tokMeta = TOKEN_TYPES.find((t) => t.id === cfg.tokenType) || TOKEN_TYPES[0];
        playersPayload.push({
          index: i,
          name: cfg.name || `Player ${i + 1}`,
          isAI: !!cfg.isAI,
          clientId: cfg.clientId || null,
          tokenType: cfg.tokenType,
          icon: tokMeta.icon,
          svg: tokMeta.svg,
          color: cfg.color,
          tile: 0,
          stats: { rolls: 0, ladders: 0, snakes: 0, highestRoll: 0 }
        });
      }

      if (this.gameMode === 'host' && this.net.connected) {
        this.net.send({
          type: 'match_start',
          players: playersPayload.map((p) => ({
            index: p.index,
            name: p.name,
            isAI: p.isAI,
            clientId: p.clientId,
            tokenType: p.tokenType,
            color: p.color
          })),
          rules: this.rules
        });
      }

      this._initBoardAndStart(playersPayload, this.rules);
    }

    _startMatchAsJoiner(remotePlayers, remoteRules) {
      this.sound.init();
      this.scene3d.clearConfetti();
      this.scene3d.stopRemoteDiceSync();
      const playersPayload = remotePlayers.map((p) => {
        const tokMeta = TOKEN_TYPES.find((t) => t.id === p.tokenType) || TOKEN_TYPES[0];
        return {
          index: p.index,
          name: p.name,
          isAI: !!p.isAI,
          clientId: p.clientId || null,
          tokenType: p.tokenType,
          icon: tokMeta.icon,
          svg: tokMeta.svg,
          color: p.color,
          tile: 0,
          stats: { rolls: 0, ladders: 0, snakes: 0, highestRoll: 0 }
        };
      });
      this._initBoardAndStart(playersPayload, remoteRules || this.rules);
    }

    _initBoardAndStart(playersPayload, rules) {
      this.rules = { ...rules };
      const preset = BOARD_PRESETS[this.rules.boardPreset] || BOARD_PRESETS.classic;
      this.ladderMap = {};
      this.snakeMap = {};
      preset.ladders.forEach((l) => { this.ladderMap[l.from] = l.to; });
      preset.snakes.forEach((s) => { this.snakeMap[s.from] = s; });

      this.players = playersPayload;
      this.scene3d.loadBoardPreset(preset);
      this.scene3d.setupDice(this.rules.diceCount);
      this.scene3d.setupPlayers(this.players);
      this.scene3d.setCameraMode('overview');

      this.currentTurnIdx = 0;
      this.dom.eventLog.innerHTML = '';
      this.dom.subtitle.textContent = `${this.players.length} Player${this.players.length > 1 ? 's' : ''} · ${preset.name} · ${this.rules.diceCount} ${this.rules.diceCount === 1 ? 'Die' : 'Dice'}`;

      this.dom.setupModal.classList.add('hidden');
      this.dom.victoryModal.classList.add('hidden');
      this.dom.topBar.classList.remove('hidden');
      this.dom.roster.classList.remove('hidden');
      this.dom.eventLogWrap.classList.remove('hidden');
      this.dom.diceHud.classList.remove('hidden');

      this._logEvent(`Match started with ${this.players.length} player${this.players.length > 1 ? 's' : ''}!`, 'bonus');
      this._prepareTurn();
    }

    _isMyTurn(player) {
      if (!player || player.isAI) return false;
      if (this.gameMode === 'local') return true;
      if (this.gameMode === 'host') {
        return !player.clientId || player.clientId === this.net.clientId;
      }
      if (this.gameMode === 'join') {
        return player.clientId === this.net.clientId;
      }
      return false;
    }

    _prepareTurn() {
      const player = this.players[this.currentTurnIdx];
      this.phase = 'ready';
      this.currentPower = 0.55;
      this.dom.diceResultChip.classList.add('hidden');

      this.scene3d.setActivePlayerHighlight(player.index, player.tile);
      if (this.scene3d.autoCamEnabled) {
        this.scene3d.setCameraMode('overview');
      }

      this._renderRoster();
      this.dom.turnDot.style.background = player.color;
      this.dom.turnDot.innerHTML = player.svg;
      this.dom.turnName.textContent = player.name;

      if (player.isAI) {
        this.dom.turnHint.textContent = 'AI Rolling...';
        this.dom.btnRoll.disabled = true;
        if (this.gameMode !== 'join') {
          this._runAITurn(player);
        }
      } else if (this._isMyTurn(player)) {
        this.dom.turnHint.textContent = 'Your Turn';
        this.dom.btnRoll.disabled = false;
      } else {
        this.dom.turnHint.textContent = `Waiting for ${player.name}...`;
        this.dom.btnRoll.disabled = true;
      }
    }

    _runAITurn(player) {
      const thinkMs = (550 + Math.random() * 350) / this.speedMode;
      setTimeout(() => {
        if (this.phase !== 'ready' || this.players[this.currentTurnIdx] !== player) return;
        this.phase = 'charging';
        this.scene3d.startDiceCharge();
        this.sound.playDiceShake();
        if (this.gameMode === 'host') this.net.send({ type: 'dice_shake' });

        const shakeMs = 340 / this.speedMode;
        const dropPower = 0.45 + Math.random() * 0.45;
        const t0 = performance.now();

        const stepAI = (now) => {
          if (this.phase !== 'charging') return;
          const u = Math.min(1, (now - t0) / shakeMs);
          this.scene3d.updateDiceCharge(0.4 + u * 0.4);
          if (u < 1) {
            requestAnimationFrame(stepAI);
          } else {
            this._executeDrop(dropPower);
          }
        };
        requestAnimationFrame(stepAI);
      }, thinkMs);
    }

    _beginHumanShake() {
      if (this.phase !== 'ready') return;
      const player = this.players[this.currentTurnIdx];
      if (!this._isMyTurn(player)) return;

      this.sound.init();
      this.phase = 'charging';
      this.charging = true;
      this.chargeStart = performance.now();
      this.currentPower = 0.55;
      this.dom.btnRoll.classList.add('charging');
      this.scene3d.startDiceCharge();
      this.sound.playDiceShake();

      if (this.gameMode === 'host') {
        this.net.send({ type: 'dice_shake' });
      } else if (this.gameMode === 'join') {
        this.net.send({ type: 'net_roll_shake' });
      }

      const tick = (now) => {
        if (!this.charging || this.phase !== 'charging') return;
        const elapsed = (now - this.chargeStart) / 1000;
        this.currentPower = 0.48 + 0.42 * (0.5 - 0.5 * Math.cos(elapsed * 4.0));
        this.scene3d.updateDiceCharge(this.currentPower);
        if (elapsed > 0.22) {
          this.sound.playRattle(this.currentPower);
        }
        this.chargeRaf = requestAnimationFrame(tick);
      };
      this.chargeRaf = requestAnimationFrame(tick);
    }

    _releaseHumanDrop() {
      if (!this.charging || this.phase !== 'charging') return;
      this.charging = false;
      if (this.chargeRaf) cancelAnimationFrame(this.chargeRaf);
      this.dom.btnRoll.classList.remove('charging');

      const heldMs = performance.now() - this.chargeStart;
      const waitMore = Math.max(0, 150 - heldMs);
      const power = 0.45 + Math.random() * 0.45;

      const fire = () => {
        if (this.phase !== 'charging') return;
        if (this.gameMode === 'join') {
          this.phase = 'rolling';
          this.dom.btnRoll.disabled = true;
          this.dom.turnHint.textContent = 'Dice Falling...';
          this.net.send({ type: 'net_roll_drop', power });
        } else {
          this._executeDrop(power);
        }
      };

      if (waitMore > 0) {
        setTimeout(fire, waitMore);
      } else {
        fire();
      }
    }

    _executeDrop(power) {
      this.phase = 'rolling';
      this.dom.btnRoll.disabled = true;
      this.dom.turnHint.textContent = 'Dice Falling...';

      this.scene3d.throwDice(power, (values) => {
        if (this.gameMode === 'host' && this.net.connected) {
          this.net.send({ type: 'dice_settled', values });
        }
        this._onDiceResolved(values);
      });
    }

    async _onDiceResolved(values) {
      if (this.phase !== 'rolling') return;
      this.phase = 'moving';

      const player = this.players[this.currentTurnIdx];
      const total = values.reduce((a, b) => a + b, 0);
      const isDoubles = values.length === 2 && values[0] === values[1];
      const isSix = values.length === 1 && values[0] === 6;

      player.stats.rolls += 1;
      if (total > player.stats.highestRoll) player.stats.highestRoll = total;

      this.dom.diceFacesDisplay.innerHTML = values
        .map((v) => `<span class="die-pip-pill">${v}</span>`)
        .join('');
      this.dom.diceTotalDisplay.textContent = `Total: ${total}${isDoubles ? ' (DOUBLES!)' : ''}`;
      this.dom.diceResultChip.classList.remove('hidden');

      this.dom.turnHint.textContent = `Rolled ${total}!`;

      const startTile = player.tile;
      const steps = [];
      let bounced = false;

      if (startTile + total <= 100) {
        for (let t = startTile + 1; t <= startTile + total; t++) {
          steps.push(t);
        }
      } else if (this.rules.exactFinish === 'any') {
        for (let t = startTile + 1; t <= 100; t++) {
          steps.push(t);
        }
      } else if (this.rules.exactFinish === 'stay') {
        this._logEvent(`${player.name} rolled ${total} — needs exact ${100 - startTile} to finish.`);
        this._showBanner('🎯', 'EXACT ROLL NEEDED!', `Needs ${100 - startTile} to land on 100`, 1300);
        await this._wait(1000 / this.speedMode);
        this._finishTurn(player, isDoubles, isSix);
        return;
      } else {
        bounced = true;
        for (let t = startTile + 1; t <= 100; t++) steps.push(t);
        const overshoot = startTile + total - 100;
        for (let t = 99; t >= 100 - overshoot; t--) steps.push(t);
      }

      for (let i = 0; i < steps.length; i++) {
        const nextTile = steps[i];
        const prevTile = player.tile;
        player.tile = nextTile;
        this.sound.playHop(i);
        await this.scene3d.animateTokenHop(player.index, prevTile, nextTile, this.players);
        this.scene3d.setActivePlayerHighlight(player.index, player.tile);
        this._renderRoster();
      }

      if (bounced) {
        this._logEvent(`${player.name} rolled ${total} and bounced back to ${player.tile}.`);
      } else {
        this._logEvent(`${player.name} rolled ${values.join(' + ')} → Tile ${player.tile}.`);
      }

      if (player.tile === 100) {
        this._handleVictory(player);
        return;
      }

      if (this.ladderMap[player.tile]) {
        const dest = this.ladderMap[player.tile];
        const from = player.tile;
        player.stats.ladders += 1;
        this.sound.playLadder();
        this._showBanner('🪜', 'LADDER CLIMB!', `${player.name}: Tile ${from} → Tile ${dest}`, 1600);
        this._logEvent(`${player.name} climbed a ladder (${from} → ${dest})!`, 'ladder');
        player.tile = dest;
        await this.scene3d.animateSpecialMove(player.index, from, dest, 'ladder');
        this.scene3d.layoutSharedTileTokens(this.players);
        this.scene3d.setActivePlayerHighlight(player.index, player.tile);
        this._renderRoster();
      } else if (this.snakeMap[player.tile]) {
        const snake = this.snakeMap[player.tile];
        const from = player.tile;
        const dest = snake.to;
        player.stats.snakes += 1;
        this.sound.playSnake();
        this._showBanner('🐍', `${snake.name.toUpperCase()}!`, `${player.name} slides ${from} → ${dest}`, 1700);
        this._logEvent(`${player.name} bitten by ${snake.name} (${from} → ${dest})!`, 'snake');
        player.tile = dest;
        await this.scene3d.animateSpecialMove(player.index, from, dest, 'snake');
        this.scene3d.layoutSharedTileTokens(this.players);
        this.scene3d.setActivePlayerHighlight(player.index, player.tile);
        this._renderRoster();
      }

      if (player.tile === 100) {
        this._handleVictory(player);
        return;
      }

      this._finishTurn(player, isDoubles, isSix);
    }

    async _finishTurn(player, isDoubles, isSix) {
      const earnedBonus = this.rules.bonusTurn === 'on' && (isDoubles || isSix);
      if (earnedBonus) {
        this.sound.playBonus();
        const reason = isDoubles ? 'DOUBLES!' : 'ROLLED A 6!';
        this._showBanner('✨', reason, `${player.name} gets a bonus roll!`, 1300);
        this._logEvent(`${player.name} earned a bonus turn (${reason})`, 'bonus');
        await this._wait(700 / this.speedMode);
        this._prepareTurn();
        return;
      }

      this.currentTurnIdx = (this.currentTurnIdx + 1) % this.players.length;
      await this._wait(350 / this.speedMode);
      this._prepareTurn();
    }

    _handleVictory(winner) {
      this.phase = 'gameover';
      this.dom.btnRoll.disabled = true;
      this.sound.playVictory();
      this.scene3d.setCameraMode('victory');
      this.scene3d.triggerVictoryConfetti();
      this._logEvent(`👑 ${winner.name} reached Square 100 and WON!`, 'bonus');

      this.dom.victoryTitle.textContent = `${winner.icon} ${winner.name} Wins!`;
      this.dom.victorySubtitle.textContent = `Conquered the board in ${winner.stats.rolls} rolls`;

      const sorted = [...this.players].sort((a, b) => b.tile - a.tile);
      this.dom.victoryStats.innerHTML = sorted
        .map((p, rank) => `
          <div class="vstat-row ${p === winner ? 'winner' : ''}">
            <span><strong>#${rank + 1}</strong> ${p.icon} ${this._escapeHtml(p.name)} ${p.isAI ? '(AI)' : ''}</span>
            <span>Tile ${p.tile} · 🪜${p.stats.ladders} · 🐍${p.stats.snakes} · 🎲${p.stats.rolls}</span>
          </div>
        `)
        .join('');

      // Joiners wait for Host to click Play Again / Menu
      if (this.gameMode === 'join') {
        this.dom.btnRematch.classList.add('hidden');
      } else {
        this.dom.btnRematch.classList.remove('hidden');
      }

      setTimeout(() => {
        if (this.phase === 'gameover') {
          this.dom.victoryModal.classList.remove('hidden');
        }
      }, 900);
    }

    _applyRename(playerIdx, nextName) {
      const p = this.players[playerIdx];
      if (!p) return;
      const clean = (nextName || `Player ${playerIdx + 1}`).slice(0, 14);
      p.name = clean;
      if (this.playerConfigs[playerIdx]) this.playerConfigs[playerIdx].name = clean;
      this.scene3d.updatePlayerName(playerIdx, clean);
      if (playerIdx === this.currentTurnIdx) {
        this.dom.turnName.textContent = clean;
      }
      this._renderRoster();
    }

    _renderRoster() {
      this.dom.roster.innerHTML = '';
      this.players.forEach((p, idx) => {
        const card = document.createElement('div');
        card.className = `roster-card ${idx === this.currentTurnIdx ? 'active' : ''}`;
        const badge = p.isAI ? '<span class="ai-badge">AI</span>' :
          (p.clientId && p.clientId === this.net.clientId && this.gameMode !== 'local') ? '<span class="ai-badge">YOU</span>' : '';

        card.innerHTML = `
          <div class="roster-avatar" style="background:${p.color}">${p.svg}</div>
          <div class="roster-info">
            <div class="roster-name-row">
              <span class="roster-name" title="Click to rename">${this._escapeHtml(p.name)}</span>
              ${badge}
            </div>
            <div class="roster-sub">🪜 ${p.stats.ladders} · 🐍 ${p.stats.snakes}</div>
          </div>
          <div class="roster-tile">${p.tile === 0 ? '—' : p.tile}</div>
        `;

        const canEdit = this.gameMode !== 'join' || p.clientId === this.net.clientId;
        const nameSpan = card.querySelector('.roster-name');
        if (canEdit) {
          nameSpan.addEventListener('click', () => {
            const inp = document.createElement('input');
            inp.type = 'text';
            inp.className = 'roster-name-edit';
            inp.maxLength = 14;
            inp.value = p.name;
            nameSpan.replaceWith(inp);
            inp.focus();
            inp.select();

            const commit = () => {
              const nextName = inp.value.trim() || `Player ${idx + 1}`;
              this._applyRename(idx, nextName);
              if (this.gameMode === 'host' && this.net.connected) {
                this.net.send({ type: 'rename_player', playerIdx: idx, name: nextName });
              } else if (this.gameMode === 'join' && this.net.connected) {
                this.net.send({ type: 'rename_player', playerIdx: idx, name: nextName });
              }
            };

            inp.addEventListener('blur', commit);
            inp.addEventListener('keydown', (ev) => {
              if (ev.key === 'Enter') inp.blur();
              if (ev.key === 'Escape') {
                inp.value = p.name;
                inp.blur();
              }
            });
          });
        }

        this.dom.roster.appendChild(card);
      });
    }

    _showBanner(icon, title, sub, durationMs = 1500) {
      if (this.bannerTimer) clearTimeout(this.bannerTimer);
      this.dom.actionBannerIcon.textContent = icon;
      this.dom.actionBannerText.textContent = title;
      this.dom.actionBannerSub.textContent = sub;
      this.dom.actionBanner.classList.remove('hidden');
      this.bannerTimer = setTimeout(() => {
        this.dom.actionBanner.classList.add('hidden');
      }, durationMs);
    }

    _logEvent(text, cls = '') {
      const li = document.createElement('li');
      if (cls) li.className = cls;
      li.textContent = text;
      this.dom.eventLog.prepend(li);
      while (this.dom.eventLog.children.length > 24) {
        this.dom.eventLog.removeChild(this.dom.eventLog.lastChild);
      }
    }

    _wait(ms) {
      return new Promise((r) => setTimeout(r, ms));
    }

    _escapeHtml(str) {
      return str.replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[c]));
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    global.game = new SnakesAndLaddersGame();
  });
})(window);
