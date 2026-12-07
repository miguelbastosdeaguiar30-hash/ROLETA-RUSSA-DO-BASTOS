/* ===== Roleta-Russa — lógica do jogo ===== */
'use strict';

/* ---------- SUAS ARTES ----------
   Coloque os arquivos em /assets e preencha os caminhos ('' = usa o placeholder).
   Use PNG com fundo transparente. Revólveres e mãos: desenhe com o cano apontando para a DIREITA. */
const ART = {
  player:'',      // jogador sentado, ESQUERDA, olhando para a direita
  cpu:'',         // adversário sentado, DIREITA, olhando para a ESQUERDA
  gun:'',         // o revólver único (cano para a DIREITA; o jogo espelha sozinho)
  handL:'',       // mãos do jogador
  handR:'',
  handCpuL:'',    // mãos do adversário (opcional)
  handCpuR:'',
  table:'',       // mesa
  background:''   // parede do porão
};

/* ---------- SEUS ÁUDIOS ----------
   names = nomes de arquivo aceitos (o jogo tenta um por um), vol = volume de 0 a 1, loop = repetir.
   Pastas testadas, nesta ordem: assets/audio/, assets/, audio/ e a pasta do index.html. */
const AUDIO = {
  click:{ names:['click.mp3'],                                            vol:.7 },              // cliques de botões (só nos menus)
  warn: { names:['dont_do_this.mp3','dont do this.mp3'],                  vol:1, loop:true },     // tela de aviso
  menu: { names:['menu_principal.mp3','MENU_PRINCIPAL.mp3','menu principal.mp3'], vol:.6, loop:true },   // menu principal
  nice: { names:['nice_job.mp3','Nice_Job.mp3','nice job.mp3'],           vol:1, loop:true },    // game over e vitória
  game: { names:['in_game.mp3','IN_GAME_.mp3','IN_GAME.mp3','in game.mp3'], vol:.12, loop:true }  // partida, bem baixinho
};
const AUDIO_DIRS = ['assets/audio/','assets/','audio/',''];

const PHRASES = ['Pew, Pew, POW!','Virou peneira','e agora Geovane?','luzes, câmera, morte','dia normal em Vila Santana:'];
const SLOTS = 10;
const $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
const rnd = (n = SLOTS) => Math.floor(Math.random() * n);

/* ---------- ESTADO ---------- */
let gun, who, holder, canSpin, busy;          // who/holder: 'player' | 'cpu' (holder null = arma na mesa)
const other = k => k === 'player' ? 'cpu' : 'player';
const newGun = () => ({ bullet: rnd(), pos: rnd() });   // UM revólver: cilindro de 10 câmaras, 1 bala

/* ---------- ARTES ---------- */
function applyArt(){
  document.querySelectorAll('.art-slot[data-slot]').forEach(el => {
    const src = ART[el.dataset.slot];
    if (!src) return;
    if (el.classList.contains('hand')) el.classList.add('has-art');
    const flame = el.querySelector('.flame');
    el.innerHTML = `<img src="${src}" alt="">`;
    if (flame) el.appendChild(flame);
  });
  [['wall', ART.background], ['table', ART.table]].forEach(([id, src]) => {
    if (src){ const e = $(id); e.classList.add('custom'); e.style.background = `center/cover url("${src}")`; }
  });
}

/* ---------- POSES: [x%, y%, rotação°, escala, espelho] — cena 2D lateral ----------
   O jogador fica à esquerda; as poses do adversário são o espelho das do jogador. */
const POSES = { player:{
  table:[50,57,0,.9,1],  idle:[36,58,0,.9,1],  hold:[34,55,25,1,1],  lift:[33,46,-40,1.05,1],
  foe:[42,50,0,1.1,1],   self:[34,38,0,.9,-1], spin:[33,52,-20,1.05,1] } };
POSES.cpu = {};
for (const n in POSES.player){ const [x,y,r,s,f] = POSES.player[n]; POSES.cpu[n] = [100-x, y, r, s, -f]; }
function place(el, [x,y,r,s,f]){
  // x,y em % do quadro de jogo (centralizado na tela); convertidos com as unidades --px/--u do CSS
  el.style.left = `calc(50% + ${x-50} * var(--px))`; el.style.top = `calc(50% + ${y-50} * var(--u))`;
  el.style.setProperty('--r', r + 'deg'); el.style.setProperty('--s', s); el.style.setProperty('--f', f);
}
/* arma + mãos de quem a segura vão juntos; as mãos do outro ficam paradas */
function hold(k, name){
  place($('gun'), POSES[k][name]); place($('hands-' + k), POSES[k][name]); place($('hands-' + other(k)), POSES[other(k)].idle);
}
function toTable(){
  place($('gun'), POSES.player.table); place($('hands-player'), POSES.player.idle); place($('hands-cpu'), POSES.cpu.idle);
}

/* ---------- SOM (sintetizado, sem arquivos) ---------- */
let ac, ambient = false, ambientOn = false, amb;   // amb = volume geral do som ambiente do porão
function audio(){ if(!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if(ac.state==='suspended') ac.resume(); return ac; }
function noise(dur, freq, vol, type = 'lowpass'){
  const a = audio(), n = a.sampleRate * dur, buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i=0;i<n;i++) d[i] = (Math.random()*2-1) * (1 - i/n);
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = buf; f.type = type; f.frequency.value = freq; g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(a.destination); s.start();
}
const sndClick = () => { noise(.04, 4000, .5); setTimeout(()=>noise(.03, 2500, .3), 70); };
const sndSpin  = () => { for (let i=0;i<12;i++) setTimeout(()=>noise(.02, 3000, .25), i*45 + i*i*2); };
function sndShot(){
  noise(.5, 1800, 1);
  const a = audio(), o = a.createOscillator(), g = a.createGain();
  o.frequency.setValueAtTime(120, a.currentTime); o.frequency.exponentialRampToValueAtTime(30, a.currentTime+.4);
  g.gain.setValueAtTime(1, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime+.5);
  o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime+.5);
}
/* Som ambiente do porão: zumbido grave + ruído abafado + pingos e rangidos raros */
function startAmbient(){
  if (ambient) return; ambient = true;
  const a = audio();
  amb = a.createGain(); amb.gain.value = 0; amb.connect(a.destination);
  [48, 50.3].forEach(f => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.value = .035; o.connect(g); g.connect(amb); o.start(); });
  const n = a.sampleRate * 3, buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0); let last = 0;
  for (let i=0;i<n;i++){ last = (last + (Math.random()*2-1) * .04) / 1.02; d[i] = last * 6; }
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = buf; s.loop = true; f.type = 'lowpass'; f.frequency.value = 220; g.gain.value = .12;
  s.connect(f); f.connect(g); g.connect(amb); s.start();
  (function events(){
    setTimeout(() => {
      if (!ambientOn){ events(); return; }               // fora da partida: silêncio
      if (Math.random() < .55){                       // pingo d'água
        const o = a.createOscillator(), v = a.createGain();
        o.frequency.setValueAtTime(1900, a.currentTime); o.frequency.exponentialRampToValueAtTime(700, a.currentTime+.12);
        v.gain.setValueAtTime(.05, a.currentTime); v.gain.exponentialRampToValueAtTime(.001, a.currentTime+.15);
        o.connect(v); v.connect(amb); o.start(); o.stop(a.currentTime+.16);
      } else noise(.9, 300, .07, 'bandpass');         // rangido distante
      events();
    }, 5000 + rnd(9000));
  })();
}

/* ---------- LÂMPADA: falhas ocasionais e discretas ---------- */
/* O som do porão (zumbido, pingos, rangidos) só existe durante a partida */
function setAmbient(on){
  if (on) startAmbient();
  ambientOn = on;
  if (amb) amb.gain.setTargetAtTime(on ? 1 : 0, ac.currentTime, .2);
}
function lampLoop(){
  setTimeout(async () => {
    if (!$('game').classList.contains('active')){ lampLoop(); return; }   // piscadas (e o zumbido delas) só na partida
    const sc = $('scene'), burst = async (off, on) => { sc.classList.add('out'); if (ac) noise(.08, 900, .08); await wait(off); sc.classList.remove('out'); await wait(on); };
    await burst(90, 80);
    if (Math.random() < .5) await burst(60, 60);
    lampLoop();
  }, 9000 + rnd(14000));
}

/* ---------- TRILHAS E EFEITOS DE ARQUIVO ---------- */
const track = {}, fades = {};
function audioFail(k){
  console.warn('Roleta-Russa: áudio "' + k + '" não encontrado. Procurei em: ' + AUDIO_DIRS.join(', '));
  const e = $('audioErr'); e.hidden = false;
  e.textContent = 'Alguns áudios não foram encontrados. Deixe a pasta assets/audio junto do index.html.';
}
function load(k){
  const a = new Audio(), list = [];
  AUDIO[k].names.forEach(n => AUDIO_DIRS.forEach(d => list.push(encodeURI(d + n))));
  let i = 0;
  a.preload = 'auto'; a.loop = !!AUDIO[k].loop; a.volume = AUDIO[k].vol;
  a.ready = new Promise(res => {                 // resolve true quando achou o arquivo, false se nenhum existe
    a.addEventListener('loadedmetadata', () => res(true));
    a.addEventListener('error', () => { i++; if (i < list.length) a.src = list[i]; else { a.failed = true; audioFail(k); res(false); } });
  });
  a.src = list[0];
  return a;
}
for (const k in AUDIO) track[k] = load(k);
function play(k){
  clearInterval(fades[k]); fades[k] = 0;
  const a = track[k], target = AUDIO[k].vol;
  a.volume = 0; a.currentTime = 0;
  const p = a.play();
  // Fade in curto em todas as trilhas, sem alterar a velocidade/ritmo do áudio.
  if (p && typeof p.then === 'function') {
    p.then(() => {
      const started = performance.now(), duration = 240;
      const ramp = () => {
        if (a.paused || fades[k]) return;
        const t = Math.min(1, (performance.now() - started) / duration);
        a.volume = target * t;
        if (t < 1) requestAnimationFrame(ramp);
        else a.volume = target;
      };
      requestAnimationFrame(ramp);
    }).catch(() => {});
  }
  return p;
}
const playQuiet = k => { const p = play(k); if (p) p.catch(() => {}); };
const active = k => !track[k].paused && !fades[k];
function fadeOut(k, ms = 500){
  const a = track[k]; if (a.paused) return;
  clearInterval(fades[k]);
  const initial = a.volume, started = performance.now();
  fades[k] = setInterval(() => {
    const t = Math.min(1, (performance.now() - started) / ms);
    a.volume = initial * (1 - t);
    if (t >= 1){
      clearInterval(fades[k]); fades[k] = 0;
      a.pause(); a.currentTime = 0; a.volume = AUDIO[k].vol;
    }
  }, 25);
}
/* --- Evento "música interrompida" + regra de prioridade do disparo ---
   musicCut    = a trilha da partida está em silêncio pelo evento (pausada, mantém a posição)
   musicLocked = houve um disparo fatal: nenhuma música toca até a próxima partida começar */
const MUSIC_EVENT_ODDS = 30, MUSIC_EVENT_EVERY = 3, MUSIC_CUT_MS = 3000, MUSIC_RETURN_MS = 2500;
let roundNo = 0, musicCut = false, musicLocked = false, evFade = 0;
function musicReset(){                         // nova partida: tudo limpo
  clearInterval(evFade); evFade = 0;
  musicCut = false; musicLocked = false; roundNo = 0;
  const a = track.game; if (a.paused) a.volume = AUDIO.game.vol;
}
function musicEventRoll(){                     // chamado a cada rodada; só sorteia de 3 em 3 (sem acumular)
  roundNo++;
  if (roundNo % MUSIC_EVENT_EVERY !== 0 || rnd(MUSIC_EVENT_ODDS) !== 0) return;
  const a = track.game;
  if (musicCut || musicLocked || a.paused || a.failed) return;     // já ativo / sem música: não empilha
  musicCut = true; clearInterval(evFade);
  const from = a.volume, t0 = performance.now();
  evFade = setInterval(() => {
    const t = Math.min(1, (performance.now() - t0) / MUSIC_CUT_MS);
    a.volume = from * (1 - t);
    if (t >= 1){ clearInterval(evFade); evFade = 0; a.pause(); }   // pausa SEM zerar currentTime
  }, 25);
}
function musicEventResume(){                   // gatilho puxado sem morte: a música volta de onde parou
  if (!musicCut || musicLocked) return;
  musicCut = false; clearInterval(evFade);
  const a = track.game, from = a.paused ? 0 : a.volume, target = AUDIO.game.vol, t0 = performance.now();
  a.volume = from;
  if (a.paused){ const p = a.play(); if (p) p.catch(() => {}); }
  evFade = setInterval(() => {
    if (musicLocked || musicCut){ clearInterval(evFade); evFade = 0; return; }
    const t = Math.min(1, (performance.now() - t0) / MUSIC_RETURN_MS);
    a.volume = from + (target - from) * t;
    if (t >= 1){ clearInterval(evFade); evFade = 0; }
  }, 25);
}
function musicLock(){                          // disparo fatal: tem prioridade sobre qualquer evento musical
  musicLocked = true; clearInterval(evFade); evFade = 0;
  if (musicCut){ const a = track.game; a.pause(); a.currentTime = 0; a.volume = AUDIO.game.vol; musicCut = false; }
}
function music(id){            // qual trilha toca em cada tela
  if (musicLocked && id !== 'game'){           // depois de um disparo: sem música no resultado e nos menus
    fadeOut('menu'); fadeOut('nice'); fadeOut('game'); return;
  }
  if (id === 'menu'){
    fadeOut('game'); fadeOut('nice');
    if (!active('menu')) playQuiet('menu');
  }
  else if (id === 'game'){
    fadeOut('menu'); fadeOut('nice');
    if (!active('game')) playQuiet('game');
  }
  else if (id === 'over'){
    fadeOut('menu'); fadeOut('game');
    playQuiet('nice');
  }
}

/* ---------- UI ---------- */
function show(id){ document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id)); $('app').dataset.screen = id; if (id === 'menu') requestAnimationFrame(fitTitle); music(id); setAmbient(id === 'game'); }
/* Menu horizontal: ajusta o título para ocupar toda a coluna da esquerda (funciona com qualquer fonte) */
function fitTitle(){
  const h = document.querySelector('#menu h1'), box = document.querySelector('#menu .logo-lockup');
  h.style.removeProperty('--fit');
  if (!$('menu').classList.contains('active') || getComputedStyle($('menu')).display !== 'grid') return;
  const r = document.createRange(); r.selectNodeContents(h);
  const w = r.getBoundingClientRect().width, cur = parseFloat(getComputedStyle(h).fontSize);
  if (w > 0) h.style.setProperty('--fit', (cur * box.clientWidth / w * .97) + 'px');
}
addEventListener('resize', fitTitle);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTitle);
function say(t){ $('log').textContent = t; }

/* ---------- MULTIPLAYER ONLINE (PeerJS): host autoritativo + ações espelhadas ---------- */
const net = { peer:null, conn:null, active:false, host:false, ready:false, localSeat:'player',
  localName:'', otherName:'', roomCode:'', applying:false, forcedGun:null, forcedSpinPos:null,
  phraseIndex:0, gameOver:false };
const netMode = () => net.active;
function netStatus(t){ $('multiStatus').textContent = t; }
function netSend(data){ if (net.conn && net.conn.open) net.conn.send(data); }
function randomRoomCode(){ return String(Math.floor(100000 + Math.random()*900000)); }
function closeNet(){
  try { if (net.conn) net.conn.close(); } catch(e){}
  try { if (net.peer) net.peer.destroy(); } catch(e){}
  Object.assign(net,{peer:null,conn:null,active:false,host:false,ready:false,localSeat:'player',
    localName:'',otherName:'',roomCode:'',applying:false,forcedGun:null,forcedSpinPos:null,
    phraseIndex:0,gameOver:false});
}
function setMultiButtons(){
  $('btnMenu').hidden = netMode();
  $('btnReplay').hidden = !netMode();
  $('btnExitMulti').hidden = !netMode();
  $('btnExitMulti').classList.remove('visible');
  if (netMode()) setTimeout(() => {
    if ($('over').classList.contains('active') && netMode()) $('btnExitMulti').classList.add('visible');
  }, 2000);
}
function startNetGame(seed){
  $('multiPanel').hidden = true;
  net.active = true; net.gameOver = false;
  net.forcedGun = {bullet:seed.bullet, pos:seed.pos};
  net.phraseIndex = seed.phraseIndex || 0;
  mode = 'net';
  $('overTitle').textContent = 'PARTIDA MULTIPLAYER';
  $('btnReplay').hidden = true; $('btnExitMulti').hidden = true;
  startGame();
}
function netDispatch(action, spinPos){
  if (!netMode() || busy || !net.ready || who !== net.localSeat) return;
  const packet = {type:'ACTION', action, spinPos};
  if (net.host) {
    netSend(packet);
    net.forcedSpinPos = spinPos;
    runNetAction(action);
  } else {
    netSend({type:'ACTION_REQUEST', action});
  }
}
function runNetAction(action){
  if (action === 'spin') spin(who);
  else if (action === 'self') actSelf(who);
  else if (action === 'foe') actFoe(who);
}
function handleNetMessage(m){
  if (!m || typeof m !== 'object') return;
  if (m.type === 'HELLO' && net.host) {
    net.otherName = String(m.name || 'Visitante').slice(0,16);
    netSend({type:'WELCOME', hostName:net.localName, guestName:net.otherName});
    const seed = {bullet:rnd(), pos:rnd(), phraseIndex:rnd(PHRASES.length)};
    netSend({type:'START', seed});
    startNetGame(seed);
  } else if (m.type === 'WELCOME' && !net.host) {
    net.otherName = String(m.hostName || 'Anfitrião').slice(0,16);
    net.localName = String(m.guestName || net.localName).slice(0,16);
    net.ready = true;
  } else if (m.type === 'START' && !net.host) {
    net.ready = true;
    startNetGame(m.seed);
  } else if (m.type === 'ACTION_REQUEST' && net.host) {
    if (net.ready && !busy && who === 'cpu' && !net.gameOver) {
      const pos = m.action === 'spin' ? rnd() : null;
      netSend({type:'ACTION', action:m.action, spinPos:pos});
      net.forcedSpinPos = pos;
      runNetAction(m.action);
    }
  } else if (m.type === 'ACTION' && !net.host) {
    (async () => {
      while (busy && !net.gameOver) await wait(40);
      if (!net.gameOver) { net.forcedSpinPos = m.spinPos; runNetAction(m.action); }
    })();
  } else if (m.type === 'REPLAY_REQUEST' && net.host) {
    if (net.gameOver) {
      const seed = {bullet:rnd(), pos:rnd(), phraseIndex:rnd(PHRASES.length)};
      netSend({type:'START', seed}); startNetGame(seed);
    }
  } else if (m.type === 'LEAVE') {
    closeNet();
    if ($('game').classList.contains('active') || $('over').classList.contains('active')) {
      refreshRecord(); show('menu');
    }
  }
}
function bindNetConnection(conn, isHost){
  net.conn = conn;
  conn.on('data', handleNetMessage);
  conn.on('open', () => {
    net.ready = true;
    if (!isHost) conn.send({type:'HELLO', name:net.localName});
    else netStatus('Jogador conectado. Iniciando partida...');
  });
  conn.on('close', () => {
    if (netMode()) {
      net.ready = false;
      if ($('game').classList.contains('active')) say('O outro jogador saiu da sala.');
    }
  });
  conn.on('error', e => { netStatus('Falha na conexão: ' + (e.message || 'tente novamente.')); });
}
function createNetRoom(){
  if (!window.Peer){ netStatus('Não foi possível carregar o PeerJS. Verifique sua conexão.'); return; }
  closeNet(); net.localName = ($('multiName').value.trim() || 'Jogador 1').slice(0,16);
  net.host = true; net.localSeat = 'player'; net.active = true;
  netStatus('Criando sala...');
  const code = randomRoomCode(); net.roomCode = code;
  const peer = new Peer(code); net.peer = peer;
  peer.on('open', id => {
    $('roomCode').value = id;
    netStatus('Sala criada! Código: ' + id + '. Aguardando outro jogador...');
  });
  peer.on('connection', conn => {
    if (net.conn) { conn.close(); return; }
    bindNetConnection(conn, true);
  });
  peer.on('error', e => {
    if (e.type === 'unavailable-id') {
      closeNet(); netStatus('Código ocupado. Toque em CRIAR SALA novamente.');
    } else netStatus('Não foi possível criar a sala: ' + (e.message || e.type));
  });
}
function joinNetRoom(){
  if (!window.Peer){ netStatus('Não foi possível carregar o PeerJS. Verifique sua conexão.'); return; }
  const code = $('roomCode').value.replace(/\D/g,'');
  if (!/^\d{6}$/.test(code)){ netStatus('Digite um código válido de 6 dígitos.'); return; }
  closeNet(); net.localName = ($('multiName').value.trim() || 'Jogador 2').slice(0,16);
  net.host = false; net.localSeat = 'cpu'; net.active = true; net.roomCode = code;
  netStatus('Conectando à sala ' + code + '...');
  const peer = new Peer(); net.peer = peer;
  peer.on('open', () => {
    const conn = peer.connect(code, {reliable:true});
    bindNetConnection(conn, false);
  });
  peer.on('error', e => netStatus('Não foi possível entrar: confira o código e tente novamente.'));
}
$('btnMulti').onclick = () => { $('multiPanel').hidden = false; netStatus('Crie uma sala ou informe o código recebido.'); };
$('btnCloseMulti').onclick = () => { $('multiPanel').hidden = true; closeNet(); };
$('multiPanel').addEventListener('click', e => { if (e.target === $('multiPanel')) { $('multiPanel').hidden = true; closeNet(); } });
$('btnCreateRoom').onclick = createNetRoom;
$('btnJoinRoom').onclick = joinNetRoom;
$('roomCode').addEventListener('input', () => { $('roomCode').value = $('roomCode').value.replace(/\D/g,'').slice(0,6); });
$('btnReplay').onclick = () => {
  if (!netMode() || !net.ready) return;
  if (net.host) {
    if (!net.gameOver) return;
    const seed = {bullet:rnd(), pos:rnd(), phraseIndex:rnd(PHRASES.length)};
    netSend({type:'START', seed}); startNetGame(seed);
  } else netSend({type:'REPLAY_REQUEST'});
};
$('btnExitMulti').onclick = () => {
  if (netMode()) netSend({type:'LEAVE'});
  setTimeout(() => { closeNet(); refreshRecord(); show('menu');
    $('btnReplay').hidden = $('btnExitMulti').hidden = true; $('btnMenu').hidden = false;
  }, 160);
};

/* ---------- MODOS: solo (vs bot), two (2 jogadores), arcade (recorde de vitórias seguidas) ---------- */
let mode = 'solo', streak = 0, best = 0, newRec = false;
const store = {
  get(){ try { return +localStorage.getItem('roletarussa_recorde') || 0; } catch(e){ return 0; } },
  set(n){ try { localStorage.setItem('roletarussa_recorde', n); } catch(e){} }
};
const human = k => netMode() ? k === net.localSeat : (k === 'player' || mode === 'two');            // quem é controlado por uma pessoa
const nm = k => netMode() ? (k === net.localSeat ? net.localName : net.otherName) : (mode === 'two' ? (k === 'player' ? 'Jogador 1' : 'Jogador 2') : (k === 'player' ? 'Você' : 'Ele'));
const to = k => mode === 'two' ? 'o ' + nm(k) : nm(k).toLowerCase();
function refreshRecord(){ best = store.get(); $('record').textContent = best ? 'Recorde no arcade: ' + best : ''; }
function refreshScore(){ $('score').hidden = mode !== 'arcade'; $('score').textContent = `Sequência: ${streak}\nRecorde: ${Math.max(best, streak)}`; }

function updateUI(){
  $('turn').textContent = netMode() ? 'VEZ DE ' + nm(who).toUpperCase() : (mode === 'two' ? 'VEZ DO ' + nm(who).toUpperCase() : (who === 'player' ? 'SUA VEZ' : 'VEZ DELE'));
  $('turn').classList.toggle('cpu', !human(who));
  $('btnSpin').disabled = !canSpin;
  $('actions').classList.toggle('show', human(who) && !busy);   // painel sobe só quando dá para escolher
}

/* ---------- REGRAS (inalteradas; UM revólver passado entre os dois) ---------- */
async function startGame(){
  musicReset();                                     // nova partida: a música pode tocar de novo, desde o início
  gun = net.forcedGun ? {...net.forcedGun} : newGun(); net.forcedGun = null; holder = null; refreshScore();
  $('blackout').classList.remove('on');
  who = 'player'; canSpin = false; busy = true; updateUI();
  toTable(); show('game'); say('Uma arma. Dois lugares.');
  await wait(1700);
  startTurn('player');                              // a arma desliza do centro até o primeiro jogador
}
async function startTurn(k){
  musicEventRoll();                                 // evento aleatório (só a cada 3 rodadas)
  who = k; canSpin = true; busy = true; updateUI();
  say('A arma desliza até ' + to(k) + '.');
  if (holder && holder !== k){ toTable(); await wait(900); }   // volta ao centro da mesa
  hold(k, 'hold'); holder = k; await wait(950);
  say(mode === 'two' ? nm(k) + ': gire o cilindro ou puxe o gatilho.' : (k === 'player' ? 'Gire o cilindro ou puxe o gatilho.' : 'Ele encara a arma...'));
  busy = false; updateUI();
  if (!human(k) && !netMode()) cpuTurn();
}
const endTurn = () => startTurn(other(who));

/* Gira o cilindro (só no início do turno) */
async function spin(k){
  if (!canSpin || busy) return;
  busy = true; canSpin = false; updateUI();
  hold(k, 'spin'); say(nm(k) + ' gira o cilindro.');
  await wait(550);
  const g = $('gun'), h = $('hands-' + k); g.classList.add('spin'); h.classList.add('spin'); sndSpin();
  gun.pos = netMode() && net.forcedSpinPos !== null ? net.forcedSpinPos : rnd(); net.forcedSpinPos = null;
  await wait(950); g.classList.remove('spin'); h.classList.remove('spin');
  hold(k, 'hold'); await wait(600);
  busy = false; updateUI();
}

/* Um disparo de `shooter` em `target`. Retorna true se atingiu. */
async function shoot(shooter, target){
  busy = true; canSpin = false; updateUI();
  hold(shooter, 'lift'); await wait(550);                       // antecipação
  hold(shooter, target === shooter ? 'self' : 'foe');
  say(target === shooter ? 'Cano na própria têmpora...' : 'Cano apontado para o outro...');
  await wait(1500);
  const hit = gun.pos === gun.bullet;
  gun.pos = (gun.pos + 1) % SLOTS;                              // o cilindro avança uma câmara
  if (hit){ await killSequence(target); return true; }
  musicEventResume();                                           // gatilho puxado e vazio: a música volta (fade-in)
  sndClick(); say('Click. Vazio.'); await wait(1000);
  return false;
}
async function actSelf(k){
  if (busy) return;
  if (await shoot(k, k)) return;
  endTurn();                                                    // vazio em si mesmo: a vez termina
}
async function actFoe(k){
  if (busy) return;
  if (await shoot(k, other(k))) return;
  say('Vazio. Agora é obrigado a atirar em si mesmo.'); await wait(1200);
  if (await shoot(k, k)) return;                                // segundo disparo: sem girar
  endTurn();
}
async function cpuTurn(){
  await wait(1500);
  if (Math.random() < .5) await spin('cpu');
  await wait(700);
  Math.random() < .5 ? await actSelf('cpu') : await actFoe('cpu');
}

/* ---------- DISPARO FATAL: chama > flash branco > preto > tela final ---------- */
function fireFx(){                                              // som + chama + flash do disparo (também usado pela letra B)
  $('gun').classList.add('fire'); sndShot();
  $('flash').classList.add('on');
}
async function killSequence(victim){
  const g = $('gun');
  musicLock();                                                  // disparo: a música só volta numa nova partida
  fireFx();
  await wait(90);
  $('blackout').classList.add('on'); $('flash').classList.remove('on'); g.classList.remove('fire');
  fadeOut('game', 400); setAmbient(false);                                         // a música some no escuro
  await wait(1800);
  const pick = () => { if (netMode()) { const p = PHRASES[net.phraseIndex % PHRASES.length]; net.phraseIndex++; return p; } return PHRASES[rnd(PHRASES.length)]; };
  const dead = victim === 'player';
  let title, phrase = '', stat = '', next = false;
  if (netMode()) {
    title = nm(other(victim)).toUpperCase() + ' VENCEU'; phrase = pick();
  } else if (mode === 'two'){                                          // 2 jogadores: vence quem sobreviver
    title = nm(other(victim)).toUpperCase() + ' VENCEU'; phrase = pick();
  } else if (dead){                                             // GAME OVER só quando o jogador morre
    title = 'GAME OVER'; phrase = pick();
    if (mode === 'arcade') stat = `Vitórias seguidas: ${streak}\n` + (newRec ? 'NOVO RECORDE!' : 'Recorde: ' + best);
  } else {                                                      // bot morreu: sem frase embaixo
    title = 'BOM TRABALHO';
    if (mode === 'arcade'){
      streak++; if (streak > best){ best = streak; store.set(best); newRec = true; }
      stat = `Vitórias seguidas: ${streak}\nRecorde: ${best}`; next = true;
    }
  }
  $('overTitle').textContent = title;
  $('phrase').textContent = phrase; $('phrase').hidden = !phrase;
  $('stat').textContent = stat; $('stat').hidden = !stat;
  $('btnNext').hidden = !next;
  if (netMode()) { net.gameOver = true; $('btnReplay').hidden = false; $('btnExitMulti').hidden = false; $('btnMenu').hidden = true; }
  show('over');
  if (netMode()) setMultiButtons();
  await wait(50); $('blackout').classList.remove('on');
}

/* ---------- AVISO INICIAL (com a voz "dont_do_this") ---------- */
let warnReady = false, warnDone = false, warnSound = false;     // warnSound: a voz já começou a tocar
const hint = $('warnHint');
const updateHint = () => { hint.textContent = warnSound ? 'toque na tela ou pressione uma tecla para continuar' : 'toque na tela para ativar o som'; };
function startWarnSound(){
  if (warnSound || warnDone) return;
  track.warn.ready.then(ok => {
    if (!ok){ warnSound = true; updateHint(); return; }          // sem arquivo: segue sem voz
    if (warnSound || warnDone) return;
    const p = play('warn');
    if (p) p.then(() => {
        warnSound = true;
        if (warnReady && !track.warn.ended){ warnReady = false; hint.classList.remove('on'); }   // começou tarde: espera terminar
        updateHint();
      }).catch(err => { if (err.name !== 'NotAllowedError'){ warnSound = true; updateHint(); } });
  });
}
function warnIsReady(){ if (warnReady) return; warnReady = true; hint.classList.add('on'); updateHint(); }
track.warn.addEventListener('ended', warnIsReady);
setTimeout(warnIsReady, 7000);                                  // garantia caso o áudio não toque
startWarnSound();                                               // tenta tocar sozinho; se o navegador bloquear, toca no 1º toque
function onWarnInput(){
  if (warnDone) return;
  if (!warnSound){ startWarnSound(); return; }                  // 1º toque só libera o som quando o autoplay é bloqueado
  if (!warnReady) return;
  warnDone = true; fadeOut('warn', 500); audio(); lampLoop(); show('menu');
}
addEventListener('keydown', onWarnInput);
addEventListener('pointerup', onWarnInput);

/* ---------- EVENTOS ---------- */
/* tela cheia (esconde o botão onde o navegador não suporta, ex.: iPhone) */
const root = document.documentElement;
const reqFull = root.requestFullscreen || root.webkitRequestFullscreen;
if (!reqFull) $('btnFull').hidden = true;
const inFull = () => document.fullscreenElement || document.webkitFullscreenElement;
$('btnFull').onclick = () => {
  const d = document;
  if (inFull()) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else { const p = reqFull.call(root); if (p && p.then) p.then(lockScreen).catch(() => {}); else lockScreen(); }
};

/* ---------- ORIENTAÇÃO (configurações) ----------
   O CSS gira o site 90° sozinho quando o aparelho está na posição contrária.
   Em tela cheia (Android) também tentamos travar a rotação real do aparelho. */
const ORIENT_KEY = 'roletarussa_orientacao';
function lockScreen(){
  const so = screen.orientation;
  if (!so || !so.lock || !inFull()) return;
  so.lock(root.dataset.orient === 'h' ? 'landscape' : 'portrait').catch(() => {});
}
function setOrient(o, save){
  root.dataset.orient = o;
  document.querySelectorAll('.opt[data-orient]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.orient === o)));
  if (save){ try { localStorage.setItem(ORIENT_KEY, o); } catch(e){} lockScreen(); }
}
setOrient(root.dataset.orient === 'h' ? 'h' : 'v', false);
document.querySelectorAll('.opt[data-orient]').forEach(b => b.onclick = () => setOrient(b.dataset.orient, true));
const openSet = on => { $('settings').hidden = !on; };
$('btnSettings').onclick = () => openSet(true);
$('btnCloseSet').onclick = () => openSet(false);
$('settings').addEventListener('click', e => { if (e.target === $('settings')) openSet(false); });
addEventListener('keydown', e => { if (e.key === 'Escape') openSet(false); });
document.addEventListener('fullscreenchange', () => { if (!inFull() && screen.orientation && screen.orientation.unlock) try { screen.orientation.unlock(); } catch(e){} });
/* som de clique: botões dos menus e telas finais; nunca nos botões de ação da partida */
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.closest('#actions')) return;
  if ((b.id === 'btnFull' || b.id === 'btnSettings') && $('game').classList.contains('active')) return;
  const c = track.click.cloneNode(); c.volume = AUDIO.click.vol; c.play().catch(() => {});
});
const start = m => () => { mode = m; if (m === 'arcade'){ streak = 0; newRec = false; } audio(); startGame(); };
$('btnPlay').onclick = start('solo');
$('btnTwo').onclick = start('two');
$('btnArcade').onclick = start('arcade');
$('btnNext').onclick = () => startGame();                       // arcade: próximo adversário, mesma sequência
$('btnMenu').onclick = () => { closeNet(); refreshRecord(); show('menu'); };
$('btnSpin').onclick = () => netMode() ? netDispatch('spin', net.host ? rnd() : null) : (human(who) && spin(who));
$('btnSelf').onclick = () => netMode() ? netDispatch('self', null) : (human(who) && actSelf(who));
$('btnFoe').onclick  = () => netMode() ? netDispatch('foe', null) : (human(who) && actFoe(who));
/* Clique na letra B de BASTOS: mesmo disparo (som, chama e flash) do jogo */
let bBusy = false;
document.querySelector('.b-hit').addEventListener('click', async () => {
  if (bBusy) return; bBusy = true;
  fireFx(); await wait(90);
  $('flash').classList.remove('on'); $('gun').classList.remove('fire');
  bBusy = false;
});
refreshRecord();
applyArt();
