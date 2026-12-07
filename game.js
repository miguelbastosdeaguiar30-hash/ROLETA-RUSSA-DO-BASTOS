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
let ac, ambient = false;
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
  [48, 50.3].forEach(f => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.value = .035; o.connect(g); g.connect(a.destination); o.start(); });
  const n = a.sampleRate * 3, buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0); let last = 0;
  for (let i=0;i<n;i++){ last = (last + (Math.random()*2-1) * .04) / 1.02; d[i] = last * 6; }
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = buf; s.loop = true; f.type = 'lowpass'; f.frequency.value = 220; g.gain.value = .12;
  s.connect(f); f.connect(g); g.connect(a.destination); s.start();
  (function events(){
    setTimeout(() => {
      if (Math.random() < .55){                       // pingo d'água
        const o = a.createOscillator(), v = a.createGain();
        o.frequency.setValueAtTime(1900, a.currentTime); o.frequency.exponentialRampToValueAtTime(700, a.currentTime+.12);
        v.gain.setValueAtTime(.05, a.currentTime); v.gain.exponentialRampToValueAtTime(.001, a.currentTime+.15);
        o.connect(v); v.connect(a.destination); o.start(); o.stop(a.currentTime+.16);
      } else noise(.9, 300, .07, 'bandpass');         // rangido distante
      events();
    }, 5000 + rnd(9000));
  })();
}

/* ---------- LÂMPADA: falhas ocasionais e discretas ---------- */
function lampLoop(){
  setTimeout(async () => {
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
function music(id){            // qual trilha toca em cada tela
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
function show(id){ document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id)); music(id); }
function say(t){ $('log').textContent = t; }
/* ---------- MODOS: solo (vs bot), two (2 jogadores), arcade (recorde de vitórias seguidas) ---------- */
let mode = 'solo', streak = 0, best = 0, newRec = false;
const store = {
  get(){ try { return +localStorage.getItem('roletarussa_recorde') || 0; } catch(e){ return 0; } },
  set(n){ try { localStorage.setItem('roletarussa_recorde', n); } catch(e){} }
};
const human = k => k === 'player' || mode === 'two';            // quem é controlado por uma pessoa
const nm = k => mode === 'two' ? (k === 'player' ? 'Jogador 1' : 'Jogador 2') : (k === 'player' ? 'Você' : 'Ele');
const to = k => mode === 'two' ? 'o ' + nm(k) : nm(k).toLowerCase();
function refreshRecord(){ best = store.get(); $('record').textContent = best ? 'Recorde no arcade: ' + best : ''; }
function refreshScore(){ $('score').hidden = mode !== 'arcade'; $('score').textContent = `Sequência: ${streak}\nRecorde: ${Math.max(best, streak)}`; }

function updateUI(){
  $('turn').textContent = mode === 'two' ? 'VEZ DO ' + nm(who).toUpperCase() : (who === 'player' ? 'SUA VEZ' : 'VEZ DELE');
  $('turn').classList.toggle('cpu', !human(who));
  $('btnSpin').disabled = !canSpin;
  $('actions').classList.toggle('show', human(who) && !busy);   // painel sobe só quando dá para escolher
}

/* ---------- REGRAS (inalteradas; UM revólver passado entre os dois) ---------- */
async function startGame(){
  gun = newGun(); holder = null; refreshScore();
  $('blackout').classList.remove('on');
  who = 'player'; canSpin = false; busy = true; updateUI();
  toTable(); show('game'); say('Uma arma. Dois lugares.');
  await wait(1700);
  startTurn('player');                              // a arma desliza do centro até o primeiro jogador
}
async function startTurn(k){
  who = k; canSpin = true; busy = true; updateUI();
  say('A arma desliza até ' + to(k) + '.');
  if (holder && holder !== k){ toTable(); await wait(900); }   // volta ao centro da mesa
  hold(k, 'hold'); holder = k; await wait(950);
  say(mode === 'two' ? nm(k) + ': gire o cilindro ou puxe o gatilho.' : (k === 'player' ? 'Gire o cilindro ou puxe o gatilho.' : 'Ele encara a arma...'));
  busy = false; updateUI();
  if (!human(k)) cpuTurn();
}
const endTurn = () => startTurn(other(who));

/* Gira o cilindro (só no início do turno) */
async function spin(k){
  if (!canSpin || busy) return;
  busy = true; canSpin = false; updateUI();
  hold(k, 'spin'); say(nm(k) + ' gira o cilindro.');
  await wait(550);
  const g = $('gun'), h = $('hands-' + k); g.classList.add('spin'); h.classList.add('spin'); sndSpin();
  gun.pos = rnd();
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
async function killSequence(victim){
  const g = $('gun');
  g.classList.add('fire'); sndShot();
  $('flash').classList.add('on');
  await wait(90);
  $('blackout').classList.add('on'); $('flash').classList.remove('on'); g.classList.remove('fire');
  fadeOut('game', 400);                                         // a música some no escuro
  await wait(1800);
  const pick = () => PHRASES[rnd(PHRASES.length)];
  const dead = victim === 'player';
  let title, phrase = '', stat = '', next = false;
  if (mode === 'two'){                                          // 2 jogadores: vence quem sobreviver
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
  show('over');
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
  warnDone = true; fadeOut('warn', 500); audio(); startAmbient(); lampLoop(); show('menu');
}
addEventListener('keydown', onWarnInput);
addEventListener('pointerup', onWarnInput);

/* ---------- EVENTOS ---------- */
/* tela cheia (esconde o botão onde o navegador não suporta, ex.: iPhone) */
const root = document.documentElement;
const reqFull = root.requestFullscreen || root.webkitRequestFullscreen;
if (!reqFull) $('btnFull').hidden = true;
$('btnFull').onclick = () => {
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else reqFull.call(root);
};
/* som de clique: botões dos menus e telas finais; nunca nos botões de ação da partida */
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.closest('#actions')) return;
  if (b.id === 'btnFull' && $('game').classList.contains('active')) return;
  const c = track.click.cloneNode(); c.volume = AUDIO.click.vol; c.play().catch(() => {});
});
const start = m => () => { mode = m; if (m === 'arcade'){ streak = 0; newRec = false; } audio(); startGame(); };
$('btnPlay').onclick = start('solo');
$('btnTwo').onclick = start('two');
$('btnArcade').onclick = start('arcade');
$('btnNext').onclick = () => startGame();                       // arcade: próximo adversário, mesma sequência
$('btnMenu').onclick = () => { refreshRecord(); show('menu'); };
$('btnSpin').onclick = () => human(who) && spin(who);
$('btnSelf').onclick = () => human(who) && actSelf(who);
$('btnFoe').onclick  = () => human(who) && actFoe(who);
refreshRecord();
applyArt();
