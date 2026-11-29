import * as THREE from "three";
import {
  getFreshPlayerSnapshots,
  isLocalWorldAuthority,
  normalizeGameLevel,
  normalizeRemoteGameLevel,
  selectConnectedAuthority,
  serializeGameLevel,
} from "./multiplayerPolicy.js";
import { RemoteEventGate } from "./multiplayerEvents.js";
import {
  createHazmatCharacter,
  createRemoteFlashlight,
  updateRemoteFlashlight,
  disposeRemoteFlashlight,
  flashlightFlicker
} from "./character.js?v=20261102-hand-beam-qte-fix";

const SEND_INTERVAL = 0.10;
const REMOTE_LERP = 12;
const REMOTE_ROTATION_LERP = 10;
const MP_LOW_END =
  (() => {
    const q = new URLSearchParams(location.search).get("quality");
    return q==="low" || q==="potato" ||
      ((navigator.hardwareConcurrency||4)<=4 && (navigator.deviceMemory||4)<=4);
  })();
const REMOTE_RENDER_DISTANCE = MP_LOW_END ? 38 : 60;

function disposeRemoteCharacterInstance(model){
  if(!model) return;
  const disposedMaterials=new Set();

  model.traverse(node=>{
    if(!node.isMesh) return;

    let ancestor=node;
    let isHeldFlashlight=false;
    while(ancestor && ancestor!==model){
      if(ancestor.name==="HeldFlashlight"){
        isHeldFlashlight=true;
        break;
      }
      ancestor=ancestor.parent;
    }

    // The hazmat mesh geometry is shared with the cached source GLB; only the
    // small procedural flashlight geometry belongs uniquely to this instance.
    if(isHeldFlashlight) node.geometry?.dispose();

    const materials=Array.isArray(node.material)?node.material:[node.material];
    for(const material of materials){
      if(!material || disposedMaterials.has(material)) continue;
      disposedMaterials.add(material);
      material.dispose();
    }
  });
}

function lerpAngle(current,target,alpha){
  const difference=Math.atan2(
    Math.sin(target-current),
    Math.cos(target-current)
  );
  return current+difference*alpha;
}

function animationForRemoteState(state){
  // A caught player is dragged by the spider; use the crouched-forward loop
  // so the remote avatar does not remain frozen in its idle pose.
  if(state?.spiderCaught) return "Crouch_Fwd_Loop";
  if(state?.crouched) return state.moving ? "Crouch_Fwd_Loop" : "Crouch_Idle_Loop";
  if(state?.running && state?.moving) return "Sprint_Loop";
  if(state?.moving) return "Walk_Loop";
  return "Idle_Loop";
}

export class Multiplayer {
  constructor({ scene, player, getLevel, getFlashlightOn, onStatus, onCount, onRoster, onGameStart, onSharedFall, onChat, onWorldEvent }) {
    this.scene = scene;
    this.player = player;
    this.getLevel = getLevel || (() => "backrooms");
    this.getFlashlightOn = getFlashlightOn || (() => true);
    this.onStatus = onStatus || (() => {});
    this.onCount = onCount || (() => {});
    this.onRoster = onRoster || (() => {});
    this.onGameStart = onGameStart || (() => {});
    this.onSharedFall = onSharedFall || (() => {});
    this.onChat = onChat || (() => {});
    this.onWorldEvent = onWorldEvent || (() => {});

    this.socket = null;
    this.room = this.getRoomName();
    this.server = this.getServerUrl();
    this.playerId = null;
    this.players = new Map();
    this.roomPlayerOrder = [];
    this.sendTimer = 0;
    this.heartbeatTimer = 0;
    this.lastSent = null;
    this.reconnectTimer = 0;
    this.closedManually = false;
    this.lastStatus = "";
    this.elapsedTime = 0;
    this.fallSequence = 0;
    this.fallStartedAt = 0;
    this.lastSharedFallSequence = 0;
    this.worldEventSequence = 0;
    this.worldEvent = null;
    this.lastRemoteWorldEventSequence = 0; // Legacy diagnostic value.
    this.lastRemoteWorldEventSequences = new Map();
    this.remoteEventGate = new RemoteEventGate();
    this.chatSequence = 0;
    this.chatMessage = "";
    this.chatSender = "";
    this.lastChatSentAt = 0;

    this.connect();
  }

  getRoomName() {
    const params = new URLSearchParams(location.search);
    return (params.get("room") || "main")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 32) || "main";
  }

  getWorldAuthorityId() {
    const connected = new Set([
      ...(this.playerId ? [String(this.playerId)] : []),
      ...Array.from(this.players.keys(), id => String(id)),
    ].filter(Boolean));
    return selectConnectedAuthority(this.roomPlayerOrder, connected);
  }

  isConnected() {
    return Boolean(
      this.socket &&
      typeof WebSocket !== "undefined" &&
      this.socket.readyState === WebSocket.OPEN
    );
  }

  isWorldAuthority() {
    const multiplayerConfigured = Boolean(this.server);
    return isLocalWorldAuthority({
      solo: !multiplayerConfigured,
      multiplayerConfigured,
      socketOpen: this.isConnected(),
      localId: this.playerId,
      authorityId: this.getWorldAuthorityId(),
    });
  }

  getPlayerSnapshots(nowMs = performance.now(), maxAgeMs = 3500) {
    const records = [];
    const localPosition = this.player?.pos;
    if (this.playerId || !this.server) {
      records.push({
        id: this.playerId || "local-solo",
        level: normalizeGameLevel(this.getLevel()),
        x: localPosition?.x,
        z: localPosition?.z,
        yaw: this.player?.yaw,
        pitch: this.player?.pitch,
        crouched: Boolean(this.player?.crouched),
        caught: Boolean(this.player?.spiderCaught),
        flashlight: Boolean(this.getFlashlightOn()),
        moving: Boolean(this.player?.isMoving),
        running: Boolean(this.player?.isRunning),
        active: true,
        validPosition: typeof localPosition?.x === "number" && Number.isFinite(localPosition.x) &&
          typeof localPosition?.z === "number" && Number.isFinite(localPosition.z),
        receivedAtMs: nowMs,
      });
    }

    for (const remote of this.players.values()) {
      const state = remote.target || remote.current;
      if (!state) continue;
      records.push({
        id: remote.id,
        level: state.level,
        x: state.x,
        z: state.z,
        yaw: state.yaw,
        pitch: state.pitch,
        crouched: state.crouched,
        caught: state.spiderCaught,
        flashlight: state.flashlight,
        moving: state.moving,
        running: state.running,
        active: true,
        validPosition: state.validPosition === true,
        receivedAtMs: remote.lastStateReceivedAt,
      });
    }

    return getFreshPlayerSnapshots(records, nowMs, maxAgeMs);
  }

  getServerUrl() {
    const params = new URLSearchParams(location.search);
    let value = params.get("server");
    const hasRoom = Boolean((params.get("room") || "").trim());

    // Multiplayer is opt-in. A normal solo/new-game URL must not silently
    // join a shared public room.
    if (!value && !hasRoom) return null;

    if (!value && (location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      value = "ws://localhost:8787";
    }

    if (!value) {
      value = "wss://deepseeker-server.deepseeker-server.workers.dev";
    }

    value = value.trim().replace(/\/$/, "");

    if (value.startsWith("http://")) {
      value = "ws://" + value.slice("http://".length);
    } else if (value.startsWith("https://")) {
      value = "wss://" + value.slice("https://".length);
    }

    return value;
  }

  disposeRemotePlayer(remote){
    if(!remote) return;
    this.scene.remove(remote.group);
    if(remote.mixer && remote.model){
      remote.mixer.stopAllAction();
      remote.mixer.uncacheRoot(remote.mixer.getRoot());
    }
    disposeRemoteCharacterInstance(remote.model);
    if(remote.nameplate){
      remote.nameplate.texture.dispose();
      remote.nameplate.material.dispose();
      remote.nameplate=null;
    }
    disposeRemoteFlashlight(this.scene,remote.remoteLight);
  }

  connect() {
    if (!this.server || this.closedManually) {
      this.setStatus("MULTIPLAYER OFFLINE");
      return;
    }

    this.setStatus("CONNECTING TO MULTIPLAYER...");

    try {
      this.socket = new WebSocket(
        `${this.server}/room/${encodeURIComponent(this.room)}`
      );
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket.addEventListener("open", () => {
      this.setStatus("MULTIPLAYER CONNECTED");
      this.socket.send(JSON.stringify({
        type: "join",
        name: this.getPlayerName(),
      }));
      this.sendState(true);
    });

    this.socket.addEventListener("message", (event) => {
      this.handleMessage(event.data);
    });

    this.socket.addEventListener("close", () => {
      this.socket = null;

      for (const remote of this.players.values()) {
        this.disposeRemotePlayer(remote);
      }
      this.players.clear();
      this.roomPlayerOrder = [];
      this.playerId = null;
      this.lastRemoteWorldEventSequences.clear();
      this.remoteEventGate.clear();
      this.lastRemoteWorldEventSequence = 0;
      this.onCount(0, 10);
      this.onRoster([]);

      if (!this.closedManually) {
        this.setStatus("MULTIPLAYER RECONNECTING...");
        this.scheduleReconnect();
      }
    });

    this.socket.addEventListener("error", () => {
      this.setStatus("MULTIPLAYER CONNECTION ERROR");
    });
  }

  scheduleReconnect() {
    if (this.reconnectTimer || this.closedManually) return;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = 0;
      this.connect();
    }, 2000);
  }

  getPlayerName() {
    const sessionKey="deepseeker-player-name-session";
    const playerKey=this.playerId
      ? "deepseeker-player-name-"+this.playerId
      : sessionKey;

    let name=null;
    try{
      name=sessionStorage.getItem(sessionKey) || null;
      if(this.playerId) name=localStorage.getItem(playerKey) || name;
    }catch{}

    if(!name) name="Player-"+Math.floor(1000+Math.random()*9000);

    try{
      sessionStorage.setItem(sessionKey,name);
      if(this.playerId) localStorage.setItem(playerKey,name);
    }catch{}

    return this.sanitizeName(name);
  }

  setStatus(message) {
    if (this.lastStatus === message) return;
    this.lastStatus = message;

    this.onStatus(message);

    if (message === "MULTIPLAYER CONNECTED") {
      setTimeout(() => {
        if (this.lastStatus === message) {
          this.onStatus("");
        }
      }, 1800);
    }
  }

  checkRemoteWorldEvent(state, playerId) {
    const sender=String(playerId||"");
    const sequence=Number(state?.worldEventSequence);
    if(!sender || !Number.isSafeInteger(sequence) || sequence<=0) return;
    const previous=this.lastRemoteWorldEventSequences.get(sender)||0;
    if(sequence<=previous) return;
    this.lastRemoteWorldEventSequences.set(sender,sequence);
    this.lastRemoteWorldEventSequence=Math.max(this.lastRemoteWorldEventSequence,sequence);

    let payload=state?.worldEventPayload;
    if(typeof payload==="string"){
      try{ payload=JSON.parse(payload); }catch{ payload={}; }
    }
    const type=this.sanitizeMessage(state?.worldEventType||"");
    if(type==="player_noise"&&!this.remoteEventGate.accept(sender,sequence,performance.now()))return;
    this.onWorldEvent({
      type,
      id:this.sanitizeMessage(state?.worldEventId||""),
      payload:payload && typeof payload==="object" ? payload : {},
      sequence,
      playerId:sender
    });
  }

  checkSharedFall(state) {
    const normalized = this.normalizeState(state || {});
    const sequence = normalized.fallSequence;

    if(sequence <= this.lastSharedFallSequence) return;

    this.lastSharedFallSequence = sequence;
    this.onSharedFall(normalized.fallStartedAt);
  }

  handleMessage(raw) {
    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }

    switch (data?.type) {
      case "welcome":
        this.playerId = data.id ?? null;
        this.roomPlayerOrder=Array.from(new Set(
          (data.players||[]).map(player=>String(player?.id||"")).filter(Boolean)
        ));
        if(this.playerId && !this.roomPlayerOrder.includes(String(this.playerId))){
          this.roomPlayerOrder.push(String(this.playerId));
        }

        for (const player of data.players || []) {
          if (!player?.id || player.id === this.playerId) continue;
          this.addOrUpdatePlayer(player);
          this.checkSharedFall(player.state);
          this.checkRemoteWorldEvent(player.state,player.id);
        }
        this.updateCount();
        break;

      case "player_joined":
      case "player_updated":
        if(data?.type==="player_joined" && data.player?.id){
          const joinedId=String(data.player.id);
          if(!this.roomPlayerOrder.includes(joinedId)) this.roomPlayerOrder.push(joinedId);
        }
        if (data.player?.id && data.player.id !== this.playerId) {
          this.addOrUpdatePlayer(data.player);
          this.checkSharedFall(data.player.state);
          this.checkRemoteWorldEvent(data.player.state,data.player.id);
          this.updateCount();
        }
        break;

      case "state": {
        if (data.id === undefined || data.id === null || String(data.id).trim() === "") return;
        if (this.playerId !== null && String(data.id) === String(this.playerId)) return;

        const remoteId = String(data.id);
        const nextState = this.normalizeState(data.state);
        let remote = this.players.get(remoteId);

        if (!remote) {
          this.addOrUpdatePlayer({
            id: remoteId,
            name: nextState.playerName || "Player",
            state: data.state || {},
          });
          remote = this.players.get(remoteId);
        } else {
          remote.target = nextState;
          remote.lastStateReceivedAt = performance.now();
        }

        if(remote){
          if(nextState.playerName && nextState.playerName!==remote.name){
            remote.name=nextState.playerName;
            this.updateNameplate(remote);
            this.updateCount();
          }
          this.checkRemoteChat(remote,nextState);
        }

        this.checkSharedFall(nextState);
        this.checkRemoteWorldEvent(nextState,remoteId);
        break;
      }

      case "player_left": {
        if (data.id === undefined || data.id === null || String(data.id).trim() === "") return;
        const remoteId = String(data.id);
        this.roomPlayerOrder=this.roomPlayerOrder.filter(id=>id!==remoteId);
        const remote = this.players.get(remoteId);
        if (!remote) return;

        this.disposeRemotePlayer(remote);
        this.players.delete(remoteId);
        this.updateCount();
        break;
      }

      case "game_start": {
        this.onGameStart();
        break;
      }
    }
  }

  updateCount() {
    this.onCount(Math.min(10, this.players.size + (this.playerId ? 1 : 0)), 10);
    this.onRoster([
      ...(this.playerId ? [{id:this.playerId, name:this.getPlayerName(), self:true}] : []),
      ...Array.from(this.players.values()).map(remote=>({
        id:remote.id,
        name:remote.name || "Player",
        self:false,
      })),
    ]);
  }

  normalizeState(state) {
    const validPosition = typeof state?.x === "number" && Number.isFinite(state.x) &&
      typeof state?.z === "number" && Number.isFinite(state.z);
    const x = validPosition ? state.x : 0;
    const z = validPosition ? state.z : 0;
    const yaw = Number(state?.yaw);

    const fallSequence = Number(state?.fallSequence);
    const fallStartedAt = Number(state?.fallStartedAt);

    return {
      x: Number.isFinite(x) ? x : 0,
      z: Number.isFinite(z) ? z : 0,
      validPosition,
      yaw: Number.isFinite(yaw) ? yaw : 0,
      pitch: Number.isFinite(Number(state?.pitch)) ? Number(state.pitch) : 0,
      level: normalizeRemoteGameLevel(state?.level),
      crouched: Boolean(state?.crouched),
      spiderCaught: Boolean(state?.spiderCaught),
      moving: Boolean(state?.moving),
      running: Boolean(state?.running),
      sliding: Boolean(state?.sliding),
      flashlight: Boolean(state?.flashlight),
      playerName: this.sanitizeName(state?.playerName || ""),
      fallSequence: Number.isFinite(fallSequence) ? fallSequence : 0,
      fallStartedAt: Number.isFinite(fallStartedAt) ? fallStartedAt : 0,
      chatSequence: Number.isFinite(Number(state?.chatSequence)) ? Number(state.chatSequence) : 0,
      chatMessage: this.sanitizeMessage(state?.chatMessage || ""),
      chatSender: this.sanitizeName(state?.chatSender || ""),
      worldEventSequence: Number.isFinite(Number(state?.worldEventSequence)) ? Number(state.worldEventSequence) : 0,
      worldEventType: this.sanitizeMessage(state?.worldEventType || ""),
      worldEventId: this.sanitizeMessage(state?.worldEventId || ""),
      worldEventPayload: state?.worldEventPayload || "",
    };
  }

  sanitizeName(name){
    const clean=String(name||"").replace(/[<>]/g,"").replace(/\s+/g," ").trim().slice(0,20);
    return clean || "Player";
  }

  sanitizeMessage(message){
    return String(message||"").replace(/[<>]/g,"").replace(/\s+/g," ").trim().slice(0,120);
  }

  setPlayerName(name){
    const clean=this.sanitizeName(name);
    try{
      sessionStorage.setItem("deepseeker-player-name-session",clean);
      if(this.playerId) localStorage.setItem("deepseeker-player-name-"+this.playerId,clean);
    }catch{}
    this.updateCount();
    this.sendState(true);
    return clean;
  }

  createNameplate(remote){
    const canvas=document.createElement("canvas");
    canvas.width=512;
    canvas.height=96;
    const context=canvas.getContext("2d");
    const texture=new THREE.CanvasTexture(canvas);
    texture.colorSpace=THREE.SRGBColorSpace;

    const material=new THREE.SpriteMaterial({
      map:texture,
      transparent:true,
      depthTest:true,
      depthWrite:false
    });
    const sprite=new THREE.Sprite(material);
    sprite.position.set(0,2.75,0);
    sprite.scale.set(3.15,.59,1);
    sprite.renderOrder=5;

    remote.nameplate={canvas,context,texture,material,sprite};
    remote.group.add(sprite);
    this.updateNameplate(remote);
  }

  updateNameplate(remote){
    if(!remote?.nameplate) return;
    const {canvas,context,texture}=remote.nameplate;
    context.clearRect(0,0,canvas.width,canvas.height);
    const name=this.sanitizeName(remote.name);
    context.font="600 30px system-ui, -apple-system, sans-serif";
    const width=Math.min(canvas.width-36,Math.max(150,context.measureText(name).width+46));
    const left=(canvas.width-width)/2;

    context.fillStyle="rgba(4,5,4,.78)";
    context.beginPath();
    context.roundRect(left,16,width,56,16);
    context.fill();

    context.fillStyle="rgba(232,225,191,.96)";
    context.textAlign="center";
    context.textBaseline="middle";
    context.fillText(name,canvas.width/2,44);
    texture.needsUpdate=true;
  }

  checkRemoteChat(remote,state){
    const sequence=state.chatSequence||0;
    if(sequence<=0 || sequence<=remote.lastChatSequence) return;

    remote.lastChatSequence=sequence;
    const message=this.sanitizeMessage(state.chatMessage);
    if(message){
      this.onChat({
        sender:this.sanitizeName(state.chatSender || remote.name || "Player"),
        message
      });
    }
  }

  sendChat(message){
    const clean=this.sanitizeMessage(message);
    if(!clean) return false;

    const now=performance.now();
    if(now-this.lastChatSentAt<350) return false;

    this.lastChatSentAt=now;
    this.chatSequence+=1;
    this.chatMessage=clean;
    this.chatSender=this.getPlayerName();
    this.sendState(true);
    this.onChat({sender:this.getPlayerName(),message:clean,self:true});
    return true;
  }

  addOrUpdatePlayer(player) {
    if (player?.id === undefined || player?.id === null) return;
    const roomId = String(player.id);
    if (!roomId || (this.playerId !== null && roomId === String(this.playerId))) return;
    if(!this.roomPlayerOrder.includes(roomId)) this.roomPlayerOrder.push(roomId);

    let remote = this.players.get(roomId);

    if (!remote) {
      const group = new THREE.Group();
      group.name = "RemoteHazmatPlayer_" + roomId;
      this.scene.add(group);

      remote = {
        id: roomId,
        name: player.name || "Player",
        group,
        model: null,
        mixer: null,
        flashlight: null,
        flashlightLens: null,
        remoteLight: createRemoteFlashlight(this.scene),
        target: this.normalizeState(player.state || {}),
        current: this.normalizeState(player.state || {}),
        nameplate:null,
        lastChatSequence:this.normalizeState(player.state || {}).chatSequence,
        animationRefresh:0,
        movingBlend:0,
        playAnimation:null,
        animationName:"",
        lastStateReceivedAt:0,
      };

      this.players.set(roomId, remote);
      this.createNameplate(remote);

      createHazmatCharacter()
        .then(character=>{
          if(!this.players.has(roomId)){
            disposeRemoteCharacterInstance(character.model);
            character.mixer?.stopAllAction();
            return;
          }

          remote.model = character.model;
          remote.mixer = character.mixer;
          remote.playAnimation = character.playAnimation || null;
          remote.animationName = "";
          if(remote.playAnimation) remote.animationName=remote.playAnimation("Idle_Loop",0)||"";
          remote.flashlight = character.flashlight;
          remote.flashlightLens=character.flashlight?.getObjectByName?.("FlashlightLens")||null;
          remote.group.add(character.model);
        })
        .catch(error=>{
          console.error("[DeepSeeker] remote hazmat failed:",error);
        });
    }else if(player.name){
      remote.name = this.sanitizeName(player.name);
      this.updateNameplate(remote);
    }

    if(player.state){
      remote.target = this.normalizeState(player.state);
      remote.lastStateReceivedAt = performance.now();
      if(!remote.hasInitialState){
        remote.current={...remote.target};
        remote.movingBlend=remote.current.moving ? 1 : 0;
        remote.hasInitialState=true;
      }
    }
  }

  hasPlayerInHouse(){
    for(const remote of this.players.values()){
      if(remote.target?.level==="house" || remote.current?.level==="house"){
        return true;
      }
    }
    return false;
  }

  getClosestBackroomsPlayerPosition(x,z){
    let closest=null;
    let closestDistance=Infinity;

    for(const remote of this.players.values()){
      const state=remote.current || remote.target;
      if(!state || state.level!=="backrooms") continue;

      const dx=state.x-x;
      const dz=state.z-z;
      const distance=dx*dx+dz*dz;

      if(distance<closestDistance){
        closestDistance=distance;
        closest={x:state.x,z:state.z};
      }
    }

    return closest;
  }

  startGameRoom() {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;

    try {
      this.socket.send(JSON.stringify({ type: "start" }));
      return true;
    } catch {
      return false;
    }
  }

  broadcastFall(startedAt = Date.now()) {
    this.fallSequence += 1;
    this.fallStartedAt = Number.isFinite(startedAt) ? startedAt : Date.now();
    this.sendState(true);
  }

  broadcastWorldEvent(type, id, payload = {}) {
    this.worldEventSequence += 1;
    this.worldEvent = {
      type: this.sanitizeMessage(type),
      id: this.sanitizeMessage(id),
      payload: payload && typeof payload === "object" ? payload : {}
    };
    this.sendState(true);
    return this.worldEventSequence;
  }

  sendState(force = false) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;

    const level = serializeGameLevel(this.getLevel());
    if (!level) return;

    const state = {
      x: Number(this.player.pos.x.toFixed(3)),
      z: Number(this.player.pos.z.toFixed(3)),
      yaw: Number(this.player.yaw.toFixed(2)),
      pitch: Number(this.player.pitch.toFixed(2)),
      level,
      crouched: Boolean(this.player.crouched),
      spiderCaught: Boolean(this.player.spiderCaught),
      moving: Math.hypot(this.player.vel.x,this.player.vel.z)>.35,
      running: Boolean(this.player.isRunning),
      sliding: Boolean(this.player.sliding),
      flashlight: Boolean(this.getFlashlightOn()),
      playerName: this.getPlayerName(),
      fallSequence: this.fallSequence,
      fallStartedAt: this.fallStartedAt,
      chatSequence: this.chatSequence,
      chatMessage: this.chatMessage,
      chatSender: this.chatSender,
      worldEventSequence: this.worldEventSequence,
      worldEventType: this.worldEvent?.type || "",
      worldEventId: this.worldEvent?.id || "",
      worldEventPayload: this.worldEvent ? JSON.stringify(this.worldEvent.payload || {}) : "",
    };

    const changed =
      !this.lastSent ||
      Math.abs(state.x - this.lastSent.x) > 0.03 ||
      Math.abs(state.z - this.lastSent.z) > 0.03 ||
      Math.abs(state.yaw - this.lastSent.yaw) > 0.03 ||
      Math.abs(state.pitch - this.lastSent.pitch) > 0.03 ||
      state.level !== this.lastSent.level ||
      state.crouched !== this.lastSent.crouched ||
      state.spiderCaught !== this.lastSent.spiderCaught ||
      state.moving !== this.lastSent.moving ||
      state.running !== this.lastSent.running ||
      state.sliding !== this.lastSent.sliding ||
      state.flashlight !== this.lastSent.flashlight ||
      state.playerName !== this.lastSent.playerName ||
      state.fallSequence !== this.lastSent.fallSequence ||
      state.fallStartedAt !== this.lastSent.fallStartedAt ||
      state.chatSequence !== this.lastSent.chatSequence ||
      state.worldEventSequence !== this.lastSent.worldEventSequence;

    const heartbeat = this.heartbeatTimer >= 1.0;

    if (!force && !changed && !heartbeat) return;

    try {
      this.socket.send(JSON.stringify({ type: "state", state }));
      this.lastSent = state;
      this.heartbeatTimer = 0;

    } catch {
      // Socket may have closed between the readyState check and send().
    }
  }

  update(dt) {
    this.elapsedTime += dt;
    this.sendTimer += dt;
    this.heartbeatTimer += dt;

    if (this.sendTimer >= SEND_INTERVAL) {
      this.sendTimer = 0;
      this.sendState();
    }

    const localLevel = normalizeGameLevel(this.getLevel());
    const stateNow = performance.now();
    for (const remote of this.players.values()) {
      remote.current.x = THREE.MathUtils.lerp(
        remote.current.x,
        remote.target.x,
        1 - Math.exp(-REMOTE_LERP * dt)
      );
      remote.current.z = THREE.MathUtils.lerp(
        remote.current.z,
        remote.target.z,
        1 - Math.exp(-REMOTE_LERP * dt)
      );
      const turnAlpha=1-Math.exp(-REMOTE_ROTATION_LERP*dt);
      remote.current.yaw=lerpAngle(remote.current.yaw,remote.target.yaw,turnAlpha);
      remote.current.pitch+=
        (remote.target.pitch-remote.current.pitch)*turnAlpha;
      remote.current.level=remote.target.level;
      remote.current.validPosition=remote.target.validPosition;
      remote.current.crouched=remote.target.crouched;
      remote.current.spiderCaught=remote.target.spiderCaught;

      // A little state smoothing prevents brief network packet gaps from
      // snapping the avatar between idle and walk every tenth of a second.
      const movementGoal=remote.target.moving?1:0;
      const movementAlpha=1-Math.exp(-(movementGoal?11:7)*dt);
      remote.movingBlend+=(movementGoal-remote.movingBlend)*movementAlpha;
      remote.current.moving=remote.movingBlend>.24;
      remote.current.running=remote.current.moving&&remote.target.running;
      remote.current.sliding=remote.target.sliding;
      remote.current.flashlight=remote.target.flashlight;
      remote.current.playerName=remote.target.playerName;

      remote.group.position.set(
        remote.current.x,
        0,
        remote.current.z
      );
      remote.group.rotation.y = remote.current.yaw + Math.PI;

      const sameLevel = remote.current.level !== null && remote.current.level === localLevel;
      const dx = remote.current.x - this.player.pos.x;
      const dz = remote.current.z - this.player.pos.z;
      const nearby = dx * dx + dz * dz < REMOTE_RENDER_DISTANCE * REMOTE_RENDER_DISTANCE;
      const stateAge = stateNow - remote.lastStateReceivedAt;
      const stateFresh = Number.isFinite(stateAge) && stateAge >= 0 && stateAge <= 3500;
      const stateRenderable = remote.current.validPosition === true && stateFresh && sameLevel && nearby;
      remote.group.visible = stateRenderable;

      if(remote.nameplate){
        remote.nameplate.sprite.visible = stateRenderable;
        remote.nameplate.material.opacity = stateRenderable
          ? Math.min(1,Math.max(0,(45-Math.sqrt(dx*dx+dz*dz))/15))
          : 0;
      }

      const wantedAnimation=animationForRemoteState(remote.current);
      if(remote.playAnimation && wantedAnimation!==remote.animationName){
        remote.animationName=remote.playAnimation(wantedAnimation,.28)||wantedAnimation;
      }

      remote.animationRefresh=(remote.animationRefresh||0)+dt;
      if(remote.mixer && remote.group.visible){
        const interval=MP_LOW_END?.10:.033;
        if(remote.animationRefresh>=interval){
          remote.mixer.update(remote.animationRefresh);
          remote.animationRefresh=0;
        }
      }

      if(remote.remoteLight && (!MP_LOW_END || nearby)){
        // Keep the beam functional even if a rig lacks the expected hand bone.
        if(remote.flashlight){
          remote.flashlight.getWorldPosition(remote.remoteLight.origin);
        }else{
          remote.remoteLight.origin.set(
            remote.current.x-Math.sin(remote.current.yaw)*.20,
            1.28,
            remote.current.z-Math.cos(remote.current.yaw)*.20
          );
        }
        const beamEnabled=remote.current.flashlight && stateRenderable;
        updateRemoteFlashlight(
          remote.remoteLight,
          remote.remoteLight.origin,
          remote.current.yaw,
          remote.current.pitch,
          beamEnabled
        );
        if(remote.flashlightLens?.material){
          remote.flashlightLens.material.emissiveIntensity=beamEnabled?2.4:.08;
          remote.flashlightLens.material.color.set(beamEnabled?0xf4e8be:0x514f40);
        }
        if(remote.remoteLight.light.visible){
          remote.remoteLight.light.intensity=27*flashlightFlicker(this.elapsedTime);
        }
      }

      remote.group.position.y = remote.current.crouched ? -0.05 : 0;
    }
  }

  disconnect() {
    this.closedManually = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = 0;
    }

    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }

    for (const remote of this.players.values()) {
      this.disposeRemotePlayer(remote);
    }
    this.players.clear();
    this.roomPlayerOrder = [];
    this.playerId = null;
    this.lastRemoteWorldEventSequences.clear();
    this.remoteEventGate.clear();
    this.lastRemoteWorldEventSequence = 0;
    this.onCount(0, 10);
    this.onRoster([]);
  }
}
