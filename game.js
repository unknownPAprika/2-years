(() => {
  'use strict';
  const memories = window.MEMORIES || [];
  const $ = (id) => document.getElementById(id);
  const canvas = $('world');
  const ctx = canvas.getContext('2d', { alpha: false });
  const topbar = $('topbar');
  const mobileControls = $('mobileControls');
  const controlsHelp = $('controlsHelp');
  const interactHint = $('interactHint');
  const joystick = $('joystick');
  const joystickKnob = $('joystickKnob');
  const progressText = $('progressText');
  const progressFill = $('progressFill');
  const TILE = 14;
  const CELL_W = 22 * TILE;
  const CELL_H = 20 * TILE;
  const WORLD_W = CELL_W * 4;
  const WORLD_H = CELL_H * Math.max(1, Math.ceil(memories.length / 4));
  const SPEED = 72;
  const keys = new Set();
  const joystickVector = { x: 0, y: 0 };
  let joystickPointerId = null;
  const visited = new Set();
  let viewW = 320, viewH = 180, dpr = 1;
  let state = 'intro';
  let lastTime = 0;
  let activeMemory = null;
  let currentPhoto = 0;
  let nearby = null;
  let toastTimer = 0;
  let chatTimers = [];
  let roadRevealIndex = null;
  let roadRevealStart = 0;
  let audioContext = null;
  let masterGain = null;
  let musicTimer = null;
  let musicEnabled = true;
  let musicStarted = false;
  let handHoldTime = 0;
  let holdingHands = false;
  let finaleStart = 0;
  let finaleReady = false;

  const themes = {
    portrait:{floor:'#586c5a',a:'#627b63',b:'#506650',edge:'#394e49'},
    sunset:{floor:'#8d765f',a:'#a58b6d',b:'#79664f',edge:'#4c4a4b'},
    home:{floor:'#765b58',a:'#866a63',b:'#694f50',edge:'#463d4b'},
    garden:{floor:'#56764f',a:'#648458',b:'#496b4a',edge:'#395542'},
    street:{floor:'#747580',a:'#85858b',b:'#686b76',edge:'#4a5060'},
    cinema:{floor:'#51465d',a:'#62546d',b:'#463c56',edge:'#302b43'},
    bar:{floor:'#694d48',a:'#7d5b50',b:'#5a403f',edge:'#3c303d'},
    concert:{floor:'#414765',a:'#4e5575',b:'#373d5d',edge:'#282d49'},
    snow:{floor:'#bbcbd0',a:'#d0dce0',b:'#aabec8',edge:'#6e8996'},
    bedroom:{floor:'#62526a',a:'#75637a',b:'#54475f',edge:'#3d344e'},
    birthday:{floor:'#775766',a:'#8b6674',b:'#65495c',edge:'#42364d'},
    bubble:{floor:'#9a8b86',a:'#b5a39a',b:'#897d7b',edge:'#625b62'},
    park:{floor:'#5a7956',a:'#68885f',b:'#4d704f',edge:'#395344'},
    car:{floor:'#656a73',a:'#777d83',b:'#565d68',edge:'#3d4554'},
    favorite:{floor:'#627a68',a:'#769078',b:'#506b5e',edge:'#3e554d'},
    graduation:{floor:'#536f69',a:'#67847b',b:'#45645d',edge:'#354e4a'},
    morning:{floor:'#777d82',a:'#8a8e8d',b:'#686f7b',edge:'#454f5b'},
    lounge:{floor:'#50485e',a:'#62576a',b:'#433c54',edge:'#302d45'},
    night:{floor:'#303955',a:'#394665',b:'#28324d',edge:'#20283f'}
  };

  function posFor(i){
    const row = Math.floor(i / 4);
    const col = row % 2 === 0 ? i % 4 : 3 - (i % 4);
    return { x: col * CELL_W + CELL_W/2, y: row * CELL_H + CELL_H/2, row, col };
  }
  const nodes = memories.map((m,i)=>({...posFor(i), index:i}));
  // Лиза — ведущая героиня, именно её перемещает игрок. Стёпа идёт рядом.
  const player = {x:nodes[0]?.x - TILE*3.5 || 80, y:nodes[0]?.y + TILE*1.35 || 100, dirX:1, dirY:0, step:0, moving:false};
  const partner = {x:player.x-TILE*2.0,y:player.y+TILE*.3,dirX:1,dirY:0,step:0,moving:false};
  const camera = {x:0,y:0};
  // Индивидуальные пиксельные спрайты Лизы и Стёпы: по 4 кадра ходьбы на каждого.
  const avatarSheet = new Image();
  avatarSheet.src = 'assets/sprites/couple-sprites.png';
  const AVATAR_FRAME_W = 32;
  const AVATAR_FRAME_H = 40;

  function resize(){
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Draw to a deliberately small internal canvas; CSS stretches it with
    // image-rendering: pixelated so portrait and landscape screens both fit.
    const pixelScale = Math.max(1.5, Math.min(3, 2.2 / Math.max(1,dpr)));
    canvas.width = Math.max(1, Math.floor(rect.width / pixelScale));
    canvas.height = Math.max(1, Math.floor(rect.height / pixelScale));
    viewW = canvas.width; viewH = canvas.height;
  }
  window.addEventListener('resize', resize, {passive:true});
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
  resize();

  function accessibleIndex(){
    let next=0;
    while(next<memories.length && visited.has(next)) next++;
    return Math.min(next, Math.max(0, memories.length-1));
  }
  function worldCellIndex(x,y){
    if(x<0 || y<0 || x>=WORLD_W || y>=WORLD_H) return Infinity;
    const col=Math.floor(x/CELL_W), row=Math.floor(y/CELL_H);
    return row*4+(row%2===0?col:3-col);
  }
  function canEnter(x,y){return worldCellIndex(x,y)<=accessibleIndex();}

  // Оригинальный романтический саундтрек: мягкое felt-piano, тёплые
  // струнные подложки, округлый бас и длинный уютный хвост реверберации.
  // Вся музыка синтезируется Web Audio API — никаких внешних файлов и запросов.
  const MUSIC_BPM = 72;
  const BEAT = 60 / MUSIC_BPM;
  const MUSIC_BAR = BEAT * 4;
  const midiHz = (note) => 440 * Math.pow(2, (note - 69) / 12);
  const musicBars = [
    {root:36, chord:[48,55,59,64,67,71], arpeggio:[64,67,71,67], melody:[[76,.35,.95],[79,1.05,.82],[81,1.85,.9],[79,2.55,.72],[76,3.18,.75]]},
    {root:35, chord:[47,55,59,62,67,71], arpeggio:[62,67,71,67], melody:[[74,.28,.8],[79,1.0,.95],[83,1.8,.82],[81,2.55,.72],[79,3.18,.8]]},
    {root:33, chord:[45,52,55,60,64,67], arpeggio:[60,64,67,64], melody:[[72,.28,.78],[76,1.0,.92],[79,1.72,.88],[81,2.45,.78],[79,3.16,.75]]},
    {root:29, chord:[41,48,52,53,57,60,64], arpeggio:[60,64,69,64], melody:[[69,.25,.7],[72,.95,.8],[76,1.7,.9],[79,2.4,.78],[76,3.12,.7]]},
    {root:40, chord:[52,55,59,60,64,67], arpeggio:[64,67,72,67], melody:[[76,.3,.76],[79,1.0,.9],[84,1.72,.86],[83,2.48,.78],[79,3.16,.72]]},
    {root:38, chord:[50,53,57,60,64,69], arpeggio:[62,65,69,65], melody:[[74,.25,.76],[77,.98,.84],[81,1.72,.9],[79,2.42,.78],[77,3.14,.72]]},
    {root:31, chord:[43,50,53,55,59,62,67], arpeggio:[62,67,71,67], melody:[[74,.25,.76],[79,.95,.9],[83,1.7,.9],[86,2.42,.76],[83,3.12,.7]]},
    {root:36, chord:[48,55,59,64,67,72], arpeggio:[64,67,72,67], melody:[[76,.25,.72],[79,.95,.86],[84,1.68,.92],[79,2.45,.78],[76,3.1,.72]]}
  ];
  const MUSIC_CYCLE = MUSIC_BAR * musicBars.length;

  let musicBus = null;
  let reverbNode = null;
  let noiseBuffer = null;

  function makeReverbImpulse(ctx, seconds=2.4, decay=2.7){
    const length = Math.floor(ctx.sampleRate * seconds);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for(let channel=0; channel<2; channel++){
      const data = impulse.getChannelData(channel);
      for(let i=0; i<length; i++){
        const fade = Math.pow(1 - i/length, decay);
        data[i] = (Math.random()*2-1) * fade * .42;
      }
    }
    return impulse;
  }
  function ensureAudioGraph(){
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if(!AudioCtx) return false;
    if(audioContext) return true;
    audioContext = new AudioCtx();
    masterGain = audioContext.createGain();
    masterGain.gain.value = 0;
    const compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = .012;
    compressor.release.value = .28;
    masterGain.connect(compressor);
    compressor.connect(audioContext.destination);

    musicBus = audioContext.createGain();
    musicBus.gain.value = .78;
    musicBus.connect(masterGain);

    // Короткое эхо и мягкая комнатная реверберация добавляют глубину пиано.
    const delay = audioContext.createDelay(1.2);
    delay.delayTime.value = .34;
    const delayFilter = audioContext.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 1700;
    const feedback = audioContext.createGain();
    feedback.gain.value = .13;
    const delayWet = audioContext.createGain();
    delayWet.gain.value = .13;
    musicBus.connect(delay);
    delay.connect(delayFilter);
    delayFilter.connect(delayWet);
    delayWet.connect(masterGain);
    delayFilter.connect(feedback);
    feedback.connect(delay);

    reverbNode = audioContext.createConvolver();
    reverbNode.buffer = makeReverbImpulse(audioContext);
    const reverbWet = audioContext.createGain();
    reverbWet.gain.value = .16;
    musicBus.connect(reverbNode);
    reverbNode.connect(reverbWet);
    reverbWet.connect(masterGain);

    noiseBuffer = audioContext.createBuffer(1, Math.floor(audioContext.sampleRate*.12), audioContext.sampleRate);
    const noise = noiseBuffer.getChannelData(0);
    for(let i=0;i<noise.length;i++) noise[i]=(Math.random()*2-1)*Math.pow(1-i/noise.length,3);
    return true;
  }
  function playPiano(freq, when, velocity=.7, duration=1.1){
    if(!audioContext || !musicBus || !musicEnabled) return;
    // Три гармоники с разным затуханием имитируют мягкое фортепиано.
    const partials = [
      {ratio:1, level:.030, decay:duration},
      {ratio:2, level:.009, decay:duration*.58},
      {ratio:3, level:.0028, decay:duration*.34}
    ];
    partials.forEach((part,index)=>{
      const osc=audioContext.createOscillator();
      const gain=audioContext.createGain();
      const filter=audioContext.createBiquadFilter();
      osc.type=index===1?'triangle':'sine';
      osc.frequency.setValueAtTime(freq*part.ratio,when);
      if(index===1) osc.detune.setValueAtTime(-2,when);
      filter.type='lowpass';filter.frequency.setValueAtTime(index===0?3600:2600,when);
      const peak=part.level*velocity;
      gain.gain.setValueAtTime(.0001,when);
      gain.gain.linearRampToValueAtTime(peak,when+.012);
      gain.gain.exponentialRampToValueAtTime(Math.max(.00008,peak*.34),when+.16);
      gain.gain.exponentialRampToValueAtTime(.00008,when+part.decay);
      osc.connect(filter);filter.connect(gain);gain.connect(musicBus);
      osc.start(when);osc.stop(when+part.decay+.06);
    });
    // Тихий молоточковый щелчок — делает атаку менее синтетической.
    if(noiseBuffer){
      const src=audioContext.createBufferSource();
      const filter=audioContext.createBiquadFilter();
      const gain=audioContext.createGain();
      src.buffer=noiseBuffer;filter.type='highpass';filter.frequency.value=1700;
      gain.gain.setValueAtTime(.0001,when);
      gain.gain.linearRampToValueAtTime(.0022*velocity,when+.004);
      gain.gain.exponentialRampToValueAtTime(.0001,when+.055);
      src.connect(filter);filter.connect(gain);gain.connect(musicBus);
      src.start(when);src.stop(when+.06);
    }
  }
  function playWarmPad(notes, when, duration){
    if(!audioContext || !musicBus || !musicEnabled) return;
    notes.slice(0,5).forEach((note,index)=>{
      const osc=audioContext.createOscillator();
      const shimmer=audioContext.createOscillator();
      const gain=audioContext.createGain();
      const filter=audioContext.createBiquadFilter();
      osc.type='sine';shimmer.type='triangle';
      osc.frequency.setValueAtTime(midiHz(note),when);
      shimmer.frequency.setValueAtTime(midiHz(note)*2,when);
      shimmer.detune.setValueAtTime(index%2===0?3:-3,when);
      filter.type='lowpass';filter.frequency.setValueAtTime(1150+index*100,when);
      const peak=index===0?.0065:.004;
      gain.gain.setValueAtTime(.0001,when);
      gain.gain.linearRampToValueAtTime(peak,when+1.05);
      gain.gain.setValueAtTime(peak,when+Math.max(1.1,duration-1.25));
      gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
      const blend=audioContext.createGain();blend.gain.value=.18;
      osc.connect(filter);shimmer.connect(blend);blend.connect(filter);filter.connect(gain);gain.connect(musicBus);
      osc.start(when);shimmer.start(when);
      osc.stop(when+duration+.05);shimmer.stop(when+duration+.05);
    });
  }
  function playBass(freq, when, duration=MUSIC_BAR*.9){
    if(!audioContext || !musicBus || !musicEnabled) return;
    const osc=audioContext.createOscillator();
    const overtone=audioContext.createOscillator();
    const gain=audioContext.createGain();
    const blend=audioContext.createGain();blend.gain.value=.14;
    osc.type='sine';overtone.type='sine';
    osc.frequency.setValueAtTime(freq,when);overtone.frequency.setValueAtTime(freq*2,when);
    gain.gain.setValueAtTime(.0001,when);
    gain.gain.linearRampToValueAtTime(.021,when+.08);
    gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
    osc.connect(gain);overtone.connect(blend);blend.connect(gain);gain.connect(musicBus);
    osc.start(when);overtone.start(when);osc.stop(when+duration+.04);overtone.stop(when+duration+.04);
  }
  function scheduleMusicCycle(startAt){
    if(!audioContext || !musicEnabled) return;
    musicBars.forEach((bar,barIndex)=>{
      const t=startAt+barIndex*MUSIC_BAR;
      playWarmPad(bar.chord,t,MUSIC_BAR*1.08);
      playBass(midiHz(bar.root),t,MUSIC_BAR*.94);
      // Разреженные переливы аккорда на фоне.
      bar.arpeggio.forEach((note,i)=>{
        const noteTime=t+(i+.25)*BEAT;
        playPiano(midiHz(note-12),noteTime,.34,1.0);
      });
      // Главная мелодия звучит как тихое пиано, без резких высоких звуков.
      bar.melody.forEach(([note,beat,velocity])=>{
        playPiano(midiHz(note),t+beat*BEAT,velocity,1.25);
      });
      if(barIndex===1 || barIndex===5){
        playPiano(midiHz(84),t+3.45*BEAT,.22,1.8);
      }
    });
    clearTimeout(musicTimer);
    musicTimer=setTimeout(()=>{
      if(musicEnabled && audioContext) scheduleMusicCycle(audioContext.currentTime+.08);
    },Math.max(100,MUSIC_CYCLE*1000-180));
  }
  function startMusic(){
    if(!musicEnabled) return;
    try{
      if(!ensureAudioGraph()) return;
      audioContext.resume?.();
      masterGain.gain.cancelScheduledValues(audioContext.currentTime);
      masterGain.gain.setTargetAtTime(.62,audioContext.currentTime,.9);
      if(!musicStarted){musicStarted=true;scheduleMusicCycle(audioContext.currentTime+.12);}
    }catch(error){console.warn('Фоновая музыка недоступна в этом браузере:',error);}
  }
  function stopMusic(){
    if(audioContext && masterGain){
      masterGain.gain.cancelScheduledValues(audioContext.currentTime);
      masterGain.gain.setTargetAtTime(0,audioContext.currentTime,.18);
    }
    clearTimeout(musicTimer);musicTimer=null;musicStarted=false;
  }
  function syncMusicButtons(){
    const label=musicEnabled?'♫ МУЗЫКА ВКЛ':'♫ МУЗЫКА ВЫКЛ';
    const top=$('musicToggle'),intro=$('introMusicToggle');
    if(top){top.setAttribute('aria-pressed',String(musicEnabled));top.innerHTML=`♫ <span>${musicEnabled?'ЗВУК ВКЛ':'ЗВУК ВЫКЛ'}</span>`;}
    if(intro){intro.setAttribute('aria-pressed',String(musicEnabled));intro.textContent=label;}
  }
  function toggleMusic(){
    musicEnabled=!musicEnabled;
    if(musicEnabled) startMusic(); else stopMusic();
    syncMusicButtons();
  }
  function playMemoryChime(){
    if(!audioContext || !musicBus || !musicEnabled) return;
    const now=audioContext.currentTime+.02;
    // Тихий светлый аккорд-колокольчик поверх основной мелодии.
    [79,84,88].forEach((note,i)=>playPiano(midiHz(note),now+i*.13,.46,.95));
  }
  function triggerMemoryLight(){
    const screen=$('memoryScreen'),particles=$('memoryLightParticles');
    if(!screen || !particles) return;
    screen.classList.remove('memory-opening');
    particles.innerHTML='';
    for(let i=0;i<22;i++){
      const spark=document.createElement('i');
      const angle=(Math.PI*2*i/22)+(Math.random()-.5)*.24;
      const distance=55+Math.random()*115;
      spark.style.setProperty('--spark-x',`${Math.cos(angle)*distance}px`);
      spark.style.setProperty('--spark-y',`${Math.sin(angle)*distance}px`);
      spark.style.setProperty('--spark-delay',`${Math.random()*.32}s`);
      spark.style.setProperty('--spark-size',`${3+Math.random()*5}px`);
      particles.appendChild(spark);
    }
    void screen.offsetWidth;
    screen.classList.add('memory-opening');
    playMemoryChime();
  }

  function showScreen(id){
    ['introScreen','chatScreen','memoryScreen','lightboxScreen','finaleScreen','endingScreen'].forEach(s=>$(s).hidden = s !== id);
  }
  function showToast(message){
    const el=$('toast'); el.textContent=message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'),1900);
  }
  function updateProgress(){
    progressText.textContent = `${visited.size} / ${memories.length}`;
    progressFill.style.width = `${memories.length ? visited.size/memories.length*100 : 0}%`;
  }
  function startGame(){
    state='game'; showScreen('');
    topbar.hidden=false; $('chapterTag').hidden=false;
    controlsHelp.hidden=false;
    mobileControls.hidden=false;
    updateProgress();
    $('chapterTag').textContent='ГЛАВА 01 · НАШИ МЕСТА';
    syncMusicButtons();
    canvas.focus?.();
  }
  function beginChat(){
    state='chat'; showScreen('chatScreen');
    $('messageOne').hidden=true; $('messageTwo').hidden=true; $('chatReveal').hidden=true;
    chatTimers.forEach(clearTimeout); chatTimers=[];
    chatTimers.push(setTimeout(()=>$('messageOne').hidden=false,500));
    chatTimers.push(setTimeout(()=>$('messageTwo').hidden=false,1800));
    chatTimers.push(setTimeout(()=>$('chatReveal').hidden=false,2850));
  }

  function openMemory(index){
    if(index<0 || index>=memories.length || index>accessibleIndex()) return;
    activeMemory=index; currentPhoto=0;
    const wasVisited=visited.has(index);
    visited.add(index); updateProgress();
    if(!wasVisited){roadRevealIndex=index;roadRevealStart=performance.now();}
    const m=memories[index];
    $('memoryEyebrow').textContent=`ВОСПОМИНАНИЕ ${String(index+1).padStart(2,'0')} / ${String(memories.length).padStart(2,'0')}`;
    $('memoryTitle').textContent=m.title;
    $('memoryNote').textContent=m.note;
    $('memoryFooterText').textContent=m.images.length===1?'один кадр, который хочется сохранить':`${m.images.length} кадров из этого воспоминания`;
    renderPhoto();
    renderThumbs();
    state='memory'; showScreen('memoryScreen');
    interactHint.hidden=true;
    triggerMemoryLight();
  }
  function renderPhoto(){
    const m=memories[activeMemory]; if(!m) return;
    const photo=m.images[currentPhoto];
    $('mainPhoto').src=photo.src; $('mainPhoto').alt=photo.alt;
    $('photoCounter').textContent=`${currentPhoto+1} / ${m.images.length}`;
    $('photoPrev').hidden=m.images.length<2; $('photoNext').hidden=m.images.length<2;
    document.querySelectorAll('.thumb-btn').forEach((b,i)=>b.classList.toggle('active',i===currentPhoto));
  }
  function renderThumbs(){
    const m=memories[activeMemory]; const row=$('thumbRow'); row.innerHTML='';
    if(m.images.length<2){row.hidden=true;return;} row.hidden=false;
    m.images.forEach((photo,i)=>{
      const b=document.createElement('button'); b.className='thumb-btn'+(i===currentPhoto?' active':'');
      b.type='button'; b.setAttribute('aria-label',`Фото ${i+1}`);
      const img=document.createElement('img'); img.src=photo.src; img.alt=''; img.loading='lazy';
      b.append(img); b.addEventListener('click',()=>{currentPhoto=i;renderPhoto();}); row.append(b);
    });
  }
  function changePhoto(delta){
    const m=memories[activeMemory]; if(!m || m.images.length<2) return;
    currentPhoto=(currentPhoto+delta+m.images.length)%m.images.length;
    renderPhoto();
    const active=$('thumbRow').children[currentPhoto]; active?.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'});
  }
  function closeMemory(){
    if(state!=='memory') return;
    state='game'; showScreen('');
    $('memoryScreen').classList.remove('memory-opening');
    if(visited.size===memories.length){
      // A quiet little epilogue comes before the anniversary letter: the two
      // heroes meet, hug, and share a glowing heart.
      state='finale';
      finaleStart=performance.now();
      finaleReady=false;
      $('finaleScreen').classList.remove('ready');
      $('finaleContinueBtn').disabled=true;
      showScreen('finaleScreen');
      topbar.hidden=true; $('chapterTag').hidden=true; controlsHelp.hidden=true; mobileControls.hidden=true;
    } else if(roadRevealIndex!==null){
      canvas.classList.remove('path-unlocked');
      void canvas.offsetWidth;
      canvas.classList.add('path-unlocked');
    }
  }
  function closeLightbox(){
    $('lightboxScreen').hidden=true;
    if(state==='lightbox') state='memory';
  }

  $('beginBtn').addEventListener('click',()=>{if(musicEnabled)startMusic();beginChat();});
  $('musicToggle').addEventListener('click',toggleMusic);
  $('introMusicToggle').addEventListener('click',toggleMusic);
  $('continueBtn').addEventListener('click',startGame);
  $('closeMemory').addEventListener('click',closeMemory);
  $('doneMemory').addEventListener('click',closeMemory);
  $('photoPrev').addEventListener('click',()=>changePhoto(-1));
  $('photoNext').addEventListener('click',()=>changePhoto(1));
  $('mainPhoto').addEventListener('click',()=>{
    const src=$('mainPhoto').src; $('lightboxPhoto').src=src; $('lightboxScreen').hidden=false; state='lightbox';
  });
  $('closeLightbox').addEventListener('click',closeLightbox);
  $('lightboxScreen').addEventListener('click',(e)=>{if(e.target===$('lightboxScreen'))closeLightbox();});
  $('touchAction').addEventListener('click',()=>{if(nearby!==null && state==='game')openMemory(nearby);});
  $('interactHint').addEventListener('click',()=>{if(nearby!==null && state==='game')openMemory(nearby);});
  $('finaleContinueBtn').addEventListener('click',showEndingCard);
  $('replayBtn').addEventListener('click',()=>{
    visited.clear(); updateProgress();
    roadRevealIndex=null;
    player.x=nodes[0].x-TILE*3.5;player.y=nodes[0].y+TILE*1.35;player.dirX=1;player.dirY=0;
    partner.x=player.x-TILE*2.0;partner.y=player.y+TILE*.3;
    handHoldTime=0;holdingHands=false;finaleReady=false;
    state='game';showScreen('');topbar.hidden=false;$('chapterTag').hidden=false;
    controlsHelp.hidden=false;mobileControls.hidden=false;
    syncMusicButtons();
  });

  // Desktop keyboard and analog touch joystick.
  const keyAlias={'KeyW':'ArrowUp','KeyA':'ArrowLeft','KeyS':'ArrowDown','KeyD':'ArrowRight'};
  window.addEventListener('keydown',(e)=>{
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
    if(e.repeat) return;
    if(e.code==='Escape'){
      if(state==='lightbox'){closeLightbox();return;}
      if(state==='memory'){closeMemory();return;}
    }
    if(state==='finale' && finaleReady && (e.code==='Enter'||e.code==='Space')){showEndingCard();return;}
    if((e.code==='KeyE'||e.code==='Space') && state==='game' && nearby!==null){openMemory(nearby);return;}
    const k=keyAlias[e.code]||e.code;
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(k)) keys.add(k);
  },{passive:false});
  window.addEventListener('keyup',(e)=>{const k=keyAlias[e.code]||e.code;keys.delete(k);});
  function setJoystickFromPointer(e){
    if(joystickPointerId!==e.pointerId) return;
    const rect=joystick.getBoundingClientRect();
    const centerX=rect.left+rect.width/2;
    const centerY=rect.top+rect.height/2;
    let x=e.clientX-centerX;
    let y=e.clientY-centerY;
    const maxRadius=rect.width*.285;
    const distance=Math.hypot(x,y);
    const deadZone=rect.width*.065;
    if(distance<=deadZone){x=0;y=0;}
    else{
      const limited=Math.min(distance,maxRadius);
      const strength=Math.min(1,(limited-deadZone)/(maxRadius-deadZone));
      x=(x/distance)*strength;
      y=(y/distance)*strength;
    }
    joystickVector.x=x;
    joystickVector.y=y;
    const travel=maxRadius;
    joystickKnob.style.transform=`translate(calc(-50% + ${x*travel}px), calc(-50% + ${y*travel}px))`;
  }
  function releaseJoystick(e){
    if(e && joystickPointerId!==null && e.pointerId!==undefined && e.pointerId!==joystickPointerId) return;
    joystickPointerId=null;
    joystickVector.x=0;joystickVector.y=0;
    joystick.classList.remove('active');
    joystickKnob.style.transform='translate(-50%,-50%)';
  }
  joystick.addEventListener('pointerdown',(e)=>{
    if(state!=='game') return;
    e.preventDefault();
    if(joystickPointerId!==null) return;
    joystickPointerId=e.pointerId;
    joystick.classList.add('active');
    try{joystick.setPointerCapture(e.pointerId);}catch(_){}
    setJoystickFromPointer(e);
  });
  joystick.addEventListener('pointermove',(e)=>{if(joystickPointerId===e.pointerId){e.preventDefault();setJoystickFromPointer(e);}});
  joystick.addEventListener('pointerup',(e)=>{e.preventDefault();releaseJoystick(e);});
  joystick.addEventListener('pointercancel',releaseJoystick);
  joystick.addEventListener('lostpointercapture',releaseJoystick);
  window.addEventListener('blur',()=>{keys.clear();releaseJoystick();});

  function hash(x,y,n=0){let v=Math.imul(x+31*n,374761393)+Math.imul(y+17*n,668265263);v=(v^(v>>>13))*1274126177;return (v^(v>>>16))>>>0;}
  function rect(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),Math.max(1,Math.round(w)),Math.max(1,Math.round(h)));}
  function drawTree(x,y,s=TILE){
    // Многослойная крона, тень и отдельные блики делают деревья объёмнее.
    ctx.fillStyle='#172c2a66';ctx.beginPath();ctx.ellipse(x+s*.52,y+s*.84,s*.48,s*.14,0,0,Math.PI*2);ctx.fill();
    rect(x+s*.42,y+s*.48,s*.18,s*.52,'#654941');
    rect(x+s*.33,y+s*.53,s*.34,s*.13,'#84604c');
    rect(x+s*.05,y+s*.12,s*.9,s*.67,'#24493f');
    rect(x+s*.17,y+s*.02,s*.67,s*.65,'#3f7352');
    rect(x+s*.25,y+s*.08,s*.5,s*.43,'#5d9561');
    rect(x+s*.12,y+s*.32,s*.3,s*.25,'#4c8358');
    rect(x+s*.62,y+s*.26,s*.25,s*.28,'#326348');
    rect(x+s*.31,y+s*.13,s*.16,s*.12,'#8db575');
    rect(x+s*.53,y+s*.2,s*.13,s*.1,'#77a66e');
    rect(x+s*.19,y+s*.48,s*.16,s*.1,'#6a9c65');
    rect(x+s*.7,y+s*.53,s*.12,s*.09,'#57895a');
  }
  function drawFlower(x,y,color='#e99ab8'){
    rect(x+3,y,3,3,color);rect(x,y+3,3,3,'#f8e6d5');rect(x+6,y+3,3,3,color);rect(x+3,y+6,3,3,color);rect(x+3,y+3,3,3,'#f5d17e');
    rect(x+4,y+9,2,5,'#4f8958');rect(x+1,y+11,3,2,'#77a66b');
  }
  function drawBench(x,y){
    rect(x,y+2,18,4,'#654a42');rect(x+1,y,16,3,'#b17d5a');rect(x+2,y+7,2,4,'#413843');rect(x+14,y+7,2,4,'#413843');
  }
  function drawLamp(x,y){
    const glow=ctx.createRadialGradient(x+6,y+4,1,x+6,y+4,17);glow.addColorStop(0,'#ffe4a866');glow.addColorStop(1,'#ffe4a800');ctx.fillStyle=glow;ctx.fillRect(x-11,y-13,34,34);
    rect(x+5,y+5,3,13,'#40394a');rect(x+3,y+16,7,2,'#66504b');rect(x+2,y+1,9,6,'#f8d99a');rect(x+4,y+2,5,3,'#fff7d9');rect(x+1,y,2,4,'#e6b77d');
  }
  function drawCar(x,y,body='#c77c83'){
    rect(x+3,y,26,38,'#313b4c');rect(x,y+5,32,28,body);rect(x+5,y+8,22,10,'#b9d1d6');rect(x+5,y+20,22,9,'#35495a');
    rect(x-2,y+7,4,8,'#202938');rect(x+30,y+7,4,8,'#202938');rect(x-2,y+25,4,8,'#202938');rect(x+30,y+25,4,8,'#202938');
    rect(x+5,y+2,6,3,'#f7d8a1');rect(x+21,y+2,6,3,'#f7d8a1');rect(x+6,y+33,5,3,'#f2d89d');rect(x+21,y+33,5,3,'#f2d89d');
  }
  function drawTable(x,y,color='#956b65'){
    rect(x,y,24,17,'#4c3a43');rect(x+2,y+2,20,13,color);rect(x+10,y+6,4,4,'#ebc79b');
    rect(x-4,y+4,4,7,'#ad7770');rect(x+24,y+4,4,7,'#ad7770');
  }
  function drawBuilding(x,y,w,h,wall='#87616a',roof='#493e57'){
    rect(x+3,y+4,w,h,'#332f42');rect(x,y,w,h-4,wall);rect(x-2,y-2,w+4,7,roof);rect(x+5,y+8,7,8,'#f1cb98');rect(x+w-13,y+8,7,8,'#f1cb98');rect(x+w/2-4,y+h-11,8,11,'#44394b');
    rect(x+2,y+3,w-4,2,'#dca2a0');
  }
  function drawHeart(x,y,color='#ee8cae'){
    const p=[[2,0],[3,0],[6,0],[7,0],[0,2],[1,2],[2,2],[3,2],[4,2],[5,2],[6,2],[7,2],[8,2],[9,2],[1,4],[2,4],[3,4],[4,4],[5,4],[6,4],[7,4],[8,4],[2,6],[3,6],[4,6],[5,6],[6,6],[7,6],[3,8],[4,8],[5,8],[6,8],[4,10],[5,10]];
    p.forEach(([a,b])=>rect(x+a*2,y+b*2,2,2,color));
  }
  function drawPond(x,y,w,h){
    rect(x,y,w,h,'#395b68');rect(x+3,y+3,w-6,h-6,'#5c98a2');rect(x+8,y+7,w*.25,2,'#b5d6d3');rect(x+w*.58,y+h*.55,w*.22,2,'#a5cbce');
    rect(x-3,y+h*.4,5,7,'#678e62');rect(x+w-2,y+h*.3,5,8,'#678e62');
  }
  function drawStage(x,y){
    rect(x,y,64,18,'#2a2e4e');rect(x+4,y+4,56,10,'#7c5b83');
    for(let i=0;i<5;i++){rect(x+8+i*12,y+2,3,4,['#ffce87','#f28caf','#a5d6ce'][i%3]);}
    rect(x+10,y+18,44,3,'#c38b9f');
  }
  function drawCake(x,y){
    rect(x,y+7,28,12,'#f0d7c6');rect(x+2,y+4,24,6,'#f6a4b8');rect(x+4,y+2,20,4,'#fff0d6');rect(x+13,y-4,2,7,'#e8bf7c');rect(x+12,y-7,4,4,'#f5d894');
  }
  function drawSofa(x,y){
    rect(x,y,42,19,'#4c4259');rect(x+2,y+2,38,15,'#ae7c8b');rect(x+4,y+4,14,10,'#d59aa6');rect(x+23,y+4,14,10,'#d59aa6');rect(x+4,y+17,5,4,'#4b3b4d');rect(x+33,y+17,5,4,'#4b3b4d');
  }
  function drawCat(x,y){
    rect(x+3,y+4,12,8,'#d2b58f');rect(x,y+1,7,7,'#cbb18d');rect(x+1,y-2,3,4,'#cbb18d');rect(x+5,y-2,3,4,'#cbb18d');rect(x+2,y+3,2,2,'#453a40');rect(x+6,y+3,2,2,'#453a40');rect(x+7,y+9,8,3,'#b79975');
  }
  function drawMirror(x,y){rect(x,y,4,28,'#46394c');rect(x+3,y+2,2,24,'#edc3cb');rect(x+6,y+2,2,24,'#a7c7c9');rect(x+2,y+28,12,3,'#49394a');}
  function drawRoomDecor(index,n){
    const x=n.x,y=n.y; const left=(n.col*CELL_W)+TILE*1.1-camera.x, top=(n.row*CELL_H)+TILE*1.2-camera.y;
    // Each small room has its own recognizable pixel-art landmark, inspired by
    // the actual subject of that album rather than a generic repeated room.
    switch(memories[index].kind){
      case 'portrait':
        drawTree(left,top,TILE*1.6);drawFlower(left+TILE*3,top+TILE*2,'#e8a1bd');drawFlower(left+TILE*4,top+TILE*2.7,'#f3d28b');drawBench(left+TILE*6,top+TILE*2.5);drawFlower(left+TILE*8,top+TILE*1.7,'#e8a1bd');break;
      case 'start':
        drawPond(left+TILE*1,top+TILE*1.5,TILE*7,TILE*4.5);drawTree(left+TILE*9,top+TILE*1,TILE*1.5);drawBench(left+TILE*6,top+TILE*7);drawFlower(left+TILE*2,top+TILE*9);break;
      case 'home':
        drawSofa(left+TILE*2,top+TILE*2);drawTable(left+TILE*6,top+TILE*3,'#c18b7e');drawLamp(left+TILE*10,top+TILE*2);drawFlower(left+TILE*10,top+TILE*8);break;
      case 'mirror':
        drawBuilding(left+TILE*2,top+TILE*1,TILE*8,TILE*6,'#9b777b','#54435b');drawMirror(left+TILE*5,top+TILE*3);drawFlower(left+TILE*10,top+TILE*8);break;
      case 'cat':
        drawTree(left+TILE*1,top+TILE*1,TILE*1.7);drawBench(left+TILE*6,top+TILE*3);drawCat(left+TILE*7,top+TILE*2);drawFlower(left+TILE*10,top+TILE*8);break;
      case 'shoes':
        for(let i=0;i<4;i++){rect(left+TILE*(2+i*2),top+TILE*(2+(i%2)*2),TILE*.7,TILE*1.4,i%2?'#e7a0b6':'#b8c8d0');rect(left+TILE*(2.1+i*2),top+TILE*(2.1+(i%2)*2),TILE*.35,TILE*.7,'#f4e3d8');}drawLamp(left+TILE*9,top+TILE*5);break;
      case 'cinema':
        drawBuilding(left+TILE*2,top+TILE*1,TILE*9,TILE*6,'#493d5d','#292d4e');rect(left+TILE*3,top+TILE*3,TILE*7,TILE*1.5,'#e38ca9');
        for(let r=0;r<3;r++)for(let c=0;c<4;c++){rect(left+TILE*(3+c*1.5),top+TILE*(8+r*1.3),TILE,TILE*.7,'#bf637f');}break;
      case 'sunset':
        drawPond(left+TILE*1,top+TILE*2,TILE*9,TILE*5);drawTree(left+TILE*10,top+TILE*1,TILE*1.7);drawBench(left+TILE*3,top+TILE*8);rect(left+TILE*7,top+TILE*1,TILE*2,TILE*2,'#f2bf88');break;
      case 'bar':
        drawBuilding(left+TILE*2,top+TILE*1,TILE*9,TILE*5,'#78524f','#45364b');drawTable(left+TILE*2,top+TILE*8,'#b97d6f');drawTable(left+TILE*7,top+TILE*8,'#b97d6f');drawLamp(left+TILE*10,top+TILE*7);break;
      case 'concert':
        drawStage(left+TILE*2,top+TILE*1);for(let r=0;r<2;r++)for(let c=0;c<7;c++){rect(left+TILE*(2+c*1.15),top+TILE*(5+r*2),5,7,['#e7a0bb','#edcc8f','#98c6c6'][((r+c)%3)]);}break;
      case 'snowheart':
        for(let i=0;i<3;i++)drawTree(left+TILE*(1+i*3),top+TILE*1,TILE*1.4);drawHeart(left+TILE*5,top+TILE*5,'#d65f86');drawHeart(left+TILE*8,top+TILE*6,'#d65f86');break;
      case 'bed':
        rect(left+TILE*2,top+TILE*1,TILE*8,TILE*6,'#3d354e');rect(left+TILE*2.5,top+TILE*1.5,TILE*7,TILE*5,'#a77d91');rect(left+TILE*3,top+TILE*2,TILE*2,TILE*1.3,'#ead2d4');rect(left+TILE*6,top+TILE*2,TILE*2,TILE*1.3,'#ead2d4');drawLamp(left+TILE*10,top+TILE*7);break;
      case 'birthday':
        drawTable(left+TILE*3,top+TILE*3,'#d6a0a5');drawCake(left+TILE*5,top+TILE*3);drawFlower(left+TILE*2,top+TILE*8,'#ef91b2');drawFlower(left+TILE*9,top+TILE*8,'#f1d28c');
        rect(left+TILE*1,top+TILE*1,4,8,'#e98cab');rect(left+TILE*9,top+TILE*1,4,8,'#e8c58b');break;
      case 'bubble':
        drawBuilding(left+TILE*2,top+TILE*1,TILE*9,TILE*5,'#c59b98','#6e5967');rect(left+TILE*5,top+TILE*7,TILE*3,TILE*4,'#ead0bd');rect(left+TILE*5.5,top+TILE*7.7,TILE*2,TILE*1,'#c17691');rect(left+TILE*6.2,top+TILE*6,TILE*.4,TILE*2,'#f3e7d4');break;
      case 'park':
        drawTree(left+TILE*1,top+TILE*1,TILE*1.7);drawTree(left+TILE*9,top+TILE*1,TILE*1.7);drawBench(left+TILE*4,top+TILE*7);drawLamp(left+TILE*8,top+TILE*7);drawFlower(left+TILE*2,top+TILE*9);break;
      case 'car':case 'car2':
        drawCar(left+TILE*4,top+TILE*2,index===20?'#8a9db7':'#d18a88');drawLamp(left+TILE*10,top+TILE*7);rect(left+TILE*2,top+TILE*8,TILE*8,TILE*.6,'#b7b2aa');break;
      case 'garden':
        for(let i=0;i<5;i++){drawTree(left+TILE*(1+(i%3)*3.2),top+TILE*(1+(i>2?5:0)),TILE*1.5);}drawBench(left+TILE*5,top+TILE*8);for(let i=0;i<4;i++)drawFlower(left+TILE*(2+i*2.2),top+TILE*10,'#e99ab8');break;
      case 'favorite':
        drawTree(left+TILE*1,top+TILE*1,TILE*1.7);drawTree(left+TILE*9,top+TILE*1,TILE*1.7);drawLamp(left+TILE*5,top+TILE*1);drawBench(left+TILE*4,top+TILE*8);break;
      case 'graduation':
        drawStage(left+TILE*2,top+TILE*1);rect(left+TILE*3,top+TILE*3,TILE*7,TILE*4,'#d3a0a7');rect(left+TILE*4,top+TILE*4,TILE*5,TILE*2,'#f2d8d0');drawFlower(left+TILE*10,top+TILE*8,'#e89ab5');break;
      case 'morning':
        drawBench(left+TILE*2,top+TILE*2);drawBench(left+TILE*8,top+TILE*7);drawLamp(left+TILE*9,top+TILE*1);drawTree(left+TILE*1,top+TILE*7,TILE*1.6);break;
      case 'lounge':
        drawSofa(left+TILE*2,top+TILE*2);drawTable(left+TILE*6,top+TILE*3,'#c58a72');drawSofa(left+TILE*7,top+TILE*7);drawLamp(left+TILE*10,top+TILE*1);break;
      case 'fireworks':
        drawTree(left+TILE*1,top+TILE*6,TILE*1.6);drawTree(left+TILE*9,top+TILE*6,TILE*1.6);
        for(let i=0;i<5;i++){const xx=left+TILE*(2+i*1.7), yy=top+TILE*(1+(i%2)*1.5);rect(xx,yy,2,2,['#ffd28b','#f29abd','#9ed7d0'][i%3]);rect(xx-4,yy+3,2,2,'#f29abd');rect(xx+5,yy+4,2,2,'#ffd28b');rect(xx+1,yy+7,2,2,'#f29abd');}break;
    }
  }

  function drawAvatar(x,y,type,step,moving=false,dirX=1){
    // Тень отделяет спрайт от тропинки, сами персонажи нарисованы отдельными
    // пиксельными спрайтами по фотографиям-портретам из архива.
    ctx.fillStyle='#14222a88';
    ctx.beginPath();ctx.ellipse(x,y+2,10,3.7,0,0,Math.PI*2);ctx.fill();
    if(!avatarSheet.complete || !avatarSheet.naturalWidth) return;
    const row=type==='girl'?0:1;
    const frame=moving?(Math.floor(step*3)%4):0;
    const sx=frame*AVATAR_FRAME_W,sy=row*AVATAR_FRAME_H;
    ctx.save();
    ctx.imageSmoothingEnabled=false;
    if(dirX<-.25){
      ctx.translate(x,y);ctx.scale(-1,1);
      ctx.drawImage(avatarSheet,sx,sy,AVATAR_FRAME_W,AVATAR_FRAME_H,-16,-38,32,40);
    }else{
      ctx.drawImage(avatarSheet,sx,sy,AVATAR_FRAME_W,AVATAR_FRAME_H,x-16,y-38,32,40);
    }
    ctx.restore();
  }

  function drawHandHold(now){
    if(!holdingHands)return;
    // In the storybook view the pair stands shoulder-to-shoulder, so their
    // clasp is a small, visible link between the nearest hands at waist level.
    const x1=player.x-camera.x+14;
    const x2=partner.x-camera.x-14;
    const y=(player.y+partner.y)/2-camera.y-18;
    const pulse=.5+.5*Math.sin(now*.006);
    ctx.save();
    ctx.lineCap='round';ctx.lineJoin='round';
    ctx.strokeStyle='#493447';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(x1,y);ctx.lineTo(x2,y);ctx.stroke();
    ctx.strokeStyle='#f4bfd0';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x1,y);ctx.lineTo(x2,y);ctx.stroke();
    ctx.fillStyle='#ffe5cf';ctx.fillRect(Math.round((x1+x2)/2)-1,Math.round(y)-1,3,3);
    ctx.globalAlpha=.65+.3*pulse;ctx.fillStyle='#ffd6df';ctx.font='8px sans-serif';ctx.textAlign='center';
    ctx.shadowColor='#f5b2c7';ctx.shadowBlur=7;
    ctx.fillText('♥',(x1+x2)/2,y-8-pulse*2);
    ctx.restore();
  }

  function drawFinaleOverlay(now){
    const elapsed=Math.max(0,(now-finaleStart)/1000);
    const w=canvas.width,h=canvas.height,cx=Math.round(w/2),cy=Math.round(h*.54);
    const ease=v=>{v=Math.max(0,Math.min(1,v));return 1-Math.pow(1-v,3);};
    const approach=ease(elapsed/2.15);
    const girlX=cx-27-(1-approach)*Math.min(120,w*.28);
    const boyX=cx+27+(1-approach)*Math.min(120,w*.28);
    const baseY=cy+33;
    const scale=Math.max(1.35,Math.min(2.05,w/430));
    const spriteW=AVATAR_FRAME_W*scale,spriteH=AVATAR_FRAME_H*scale;
    const frame=elapsed<2.1?Math.floor(elapsed*3)%4:0;

    ctx.save();
    ctx.fillStyle='rgba(13,17,31,.70)';ctx.fillRect(0,0,w,h);
    const glow=ctx.createRadialGradient(cx,cy-4,5,cx,cy-4,Math.max(w,h)*.47);
    glow.addColorStop(0,'rgba(255,215,208,.24)');glow.addColorStop(.42,'rgba(241,164,190,.10)');glow.addColorStop(1,'rgba(13,17,31,0)');
    ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);

    // Small drifting fireflies make this moment feel like a soft storybook ending.
    for(let i=0;i<24;i++){
      const a=now*.00035+i*2.399;
      const radius=34+(hash(i,7,91)%100);
      const px=cx+Math.cos(a)*radius*(w/Math.max(1,h));
      const py=cy-8+Math.sin(a*1.23)*radius*.76;
      const alpha=.18+.48*(.5+.5*Math.sin(now*.003+i));
      ctx.globalAlpha=alpha;ctx.fillStyle=i%3===0?'#ffe9b7':'#f3bfd0';
      ctx.fillRect(Math.round(px),Math.round(py),2,2);
    }
    ctx.globalAlpha=1;

    if(avatarSheet.complete&&avatarSheet.naturalWidth){
      ctx.imageSmoothingEnabled=false;
      const drawBig=(type,x,flip)=>{
        const row=type==='girl'?0:1;
        ctx.save();
        if(flip){ctx.translate(x,baseY-spriteH);ctx.scale(-1,1);ctx.drawImage(avatarSheet,frame*AVATAR_FRAME_W,row*AVATAR_FRAME_H,AVATAR_FRAME_W,AVATAR_FRAME_H,-spriteW/2,0,spriteW,spriteH);}
        else ctx.drawImage(avatarSheet,frame*AVATAR_FRAME_W,row*AVATAR_FRAME_H,AVATAR_FRAME_W,AVATAR_FRAME_H,x-spriteW/2,baseY-spriteH,spriteW,spriteH);
        ctx.restore();
      };
      // They walk toward one another, then settle shoulder-to-shoulder.
      drawBig('girl',girlX,true);
      drawBig('boy',boyX,false);

      if(elapsed>1.8){
        const hug=ease((elapsed-1.8)/.85);
        const armY=baseY-spriteH*.37;
        const overlap= Math.max(0, Math.min(1,hug));
        ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
        // Two soft pixel-art arms wrap around the other person.
        ctx.strokeStyle='#754a62';ctx.lineWidth=7*scale/1.7;
        ctx.beginPath();ctx.moveTo(girlX+spriteW*.10,armY+4);ctx.quadraticCurveTo(cx-7,armY+18,cx+spriteW*.27*overlap,armY+7);ctx.stroke();
        ctx.strokeStyle='#e7a0b7';ctx.lineWidth=4*scale/1.7;
        ctx.beginPath();ctx.moveTo(girlX+spriteW*.10,armY+4);ctx.quadraticCurveTo(cx-7,armY+18,cx+spriteW*.27*overlap,armY+7);ctx.stroke();
        ctx.strokeStyle='#3f5b5c';ctx.lineWidth=7*scale/1.7;
        ctx.beginPath();ctx.moveTo(boyX-spriteW*.10,armY+6);ctx.quadraticCurveTo(cx+8,armY+23,cx-spriteW*.27*overlap,armY+8);ctx.stroke();
        ctx.strokeStyle='#a8c9c1';ctx.lineWidth=4*scale/1.7;
        ctx.beginPath();ctx.moveTo(boyX-spriteW*.10,armY+6);ctx.quadraticCurveTo(cx+8,armY+23,cx-spriteW*.27*overlap,armY+8);ctx.stroke();
        ctx.restore();
      }
    }

    // A little heart appears once they have found each other.
    if(elapsed>2.05){
      const pulse=1+.12*Math.sin(now*.005);
      ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.font=`${Math.round(27*scale*pulse)}px Georgia,serif`;
      ctx.shadowColor='#ffadc9';ctx.shadowBlur=22;
      ctx.fillStyle='#ffb6cb';ctx.fillText('♥',cx,cy-spriteH*.83-12+Math.sin(now*.002)*4);
      ctx.restore();
    }

    // Fade-in the continue cue only after the embrace has fully settled.
    if(elapsed>4.1&&!finaleReady){
      finaleReady=true;
      $('finaleContinueBtn').disabled=false;
      $('finaleScreen').classList.add('ready');
    }
    ctx.restore();
  }

  function showEndingCard(){
    if(state!=='finale')return;
    state='ending';showScreen('endingScreen');
  }

  function drawNameTag(x,y,label,accent){
    ctx.font='bold 6px monospace';ctx.textAlign='center';ctx.textBaseline='middle';
    const width=ctx.measureText(label).width+8;
    rect(x-width/2,y-49,width,10,'#202438e8');
    rect(x-width/2,y-49,width,1,accent);
    ctx.fillStyle='#fff4e8';ctx.fillText(label,x,y-44);
  }

  function drawRoadSegment(ax,ay,bx,by,highlight=false){
    const t=performance.now();
    ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
    const x1=ax-camera.x,y1=ay-camera.y,x2=bx-camera.x,y2=by-camera.y;
    if(highlight){
      const pulse=.5+.5*Math.sin((t-roadRevealStart)/170);
      ctx.strokeStyle=`rgba(255,224,170,${.16+.22*pulse})`;ctx.lineWidth=TILE*2.8;
      ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    }
    ctx.strokeStyle='#344348';ctx.lineWidth=TILE*2.0;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    ctx.strokeStyle='#75675f';ctx.lineWidth=TILE*1.55;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    ctx.strokeStyle='#bba184';ctx.lineWidth=TILE*1.2;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    ctx.strokeStyle='#e6d1aa';ctx.lineWidth=1.35;ctx.setLineDash([3,5]);ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([]);
    // Little flat stones at the road edge.
    const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len;
    for(let k=1;k<7;k++){
      const f=k/7,side=k%2?1:-1;
      const sx=x1+dx*f+nx*side*TILE*.9,sy=y1+dy*f+ny*side*TILE*.9;
      rect(sx-1.5,sy-1,3,2,k%2?'#8f8276':'#c7ae8d');
    }
    ctx.restore();
  }

  function drawRoomAtmosphere(index,n){
    const left=n.col*CELL_W-camera.x,top=n.row*CELL_H-camera.y;
    const right=left+CELL_W,bottom=top+CELL_H;
    // Small border gardens make each clearing feel like a little diorama.
    const seed=hash(index,17,5);
    for(let k=0;k<8;k++){
      const x=left+TILE*(1+(k*2.55)%19),y=top+TILE*(1+(k%2?17:1));
      if(k%3===0)drawFlower(x,y,k%2?'#eaa5bd':'#f0d18a');
      else if(k%3===1)drawTree(x,y,TILE*.9);
      else {rect(x,y+3,7,4,'#315a48');rect(x+2,y,4,4,'#4f8158');rect(x+3,y+1,2,2,'#82a96f');}
    }
    // Scattered stepping stones near the main landmark.
    for(let k=0;k<5;k++){
      const x=left+TILE*(3+(k*3.7)%15),y=top+TILE*(12+(k%2)*1.1);
      rect(x,y,5,2,'#9b9280');rect(x+1,y-1,3,1,'#c9b79b');
    }
  }

  function drawFogRoom(index,now){
    const row=Math.floor(index/4),col=row%2===0?index%4:3-(index%4);
    const x=col*CELL_W-camera.x,y=row*CELL_H-camera.y;
    if(x+CELL_W<0||y+CELL_H<0||x>viewW||y>viewH)return;
    ctx.save();
    // A continuous opaque base prevents the hidden rooms from showing through in blocks.
    ctx.fillStyle='#bdcbd0';ctx.fillRect(x,y,CELL_W,CELL_H);
    for(let i=0;i<10;i++){
      const h=hash(i,index,9),cx=x+((h%97)/97)*CELL_W+Math.sin(now*.00022+i+index)*12;
      const cy=y+(((h>>>7)%89)/89)*CELL_H+Math.cos(now*.00018+i)*9;
      const r=24+(h%24);
      const puff=ctx.createRadialGradient(cx,cy,1,cx,cy,r);
      puff.addColorStop(0,'rgba(248,250,246,.23)');puff.addColorStop(.48,'rgba(237,244,241,.12)');puff.addColorStop(1,'rgba(231,239,237,0)');
      ctx.fillStyle=puff;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fill();
    }
    ctx.globalAlpha=.2;ctx.fillStyle='#fff5df';
    for(let i=0;i<10;i++){
      const h=hash(i,index,22),px=x+(h%Math.max(1,CELL_W-4))+2,py=y+((h>>>8)%Math.max(1,CELL_H-4))+2;
      rect(px,py,2,2,'#fbf2df');
    }
    ctx.restore();
  }

  function drawFogFrontier(access,now){
    if(access>=memories.length-1)return;
    const current=nodes[access],next=nodes[access+1];
    const fx=(current.x+next.x)/2-camera.x,fy=(current.y+next.y)/2-camera.y;
    const dx=Math.sign(next.x-current.x),dy=Math.sign(next.y-current.y);
    const currentRow=Math.floor(access/4),currentCol=currentRow%2===0?access%4:3-(access%4);
    const roomX=currentCol*CELL_W-camera.x,roomY=currentRow*CELL_H-camera.y;
    ctx.save();
    // Feather the leading edge of the mist into the explored clearing.
    if(dx>0){
      const g=ctx.createLinearGradient(fx-150,fy,fx,fy);g.addColorStop(0,'rgba(189,203,208,0)');g.addColorStop(.65,'rgba(189,203,208,.42)');g.addColorStop(1,'rgba(189,203,208,.94)');
      ctx.fillStyle=g;ctx.fillRect(fx-150,roomY,150,CELL_H);
    }else if(dx<0){
      const g=ctx.createLinearGradient(fx+150,fy,fx,fy);g.addColorStop(0,'rgba(189,203,208,0)');g.addColorStop(.65,'rgba(189,203,208,.42)');g.addColorStop(1,'rgba(189,203,208,.94)');
      ctx.fillStyle=g;ctx.fillRect(fx,roomY,150,CELL_H);
    }else if(dy>0){
      const g=ctx.createLinearGradient(fx,fy-130,fx,fy);g.addColorStop(0,'rgba(189,203,208,0)');g.addColorStop(.65,'rgba(189,203,208,.42)');g.addColorStop(1,'rgba(189,203,208,.94)');
      ctx.fillStyle=g;ctx.fillRect(roomX,fy-130,CELL_W,130);
    }
    // A soft bank of floating cloudlets marks the edge without a hard wall.
    ctx.globalAlpha=.62+.07*Math.sin(now*.0018);
    for(let k=-6;k<=6;k++){
      const ox=dx!==0?fx:fx+k*CELL_W/12,oy=dx!==0?fy+k*CELL_H/12:fy;
      const radius=26+((k+6)%3)*6;
      const cloud=ctx.createRadialGradient(ox,oy,2,ox,oy,radius);
      cloud.addColorStop(0,'rgba(245,248,241,.2)');cloud.addColorStop(1,'rgba(232,240,237,0)');
      ctx.fillStyle=cloud;ctx.beginPath();ctx.arc(ox,oy,radius,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }

  function drawWorld(){
    const w=canvas.width,h=canvas.height,now=performance.now(),access=accessibleIndex();
    ctx.fillStyle='#263a3a';ctx.fillRect(0,0,w,h);
    const startX=Math.floor(camera.x/TILE)-1,endX=Math.ceil((camera.x+w)/TILE)+1;
    const startY=Math.floor(camera.y/TILE)-1,endY=Math.ceil((camera.y+h)/TILE)+1;
    for(let ty=startY;ty<endY;ty++){
      for(let tx=startX;tx<endX;tx++){
        const px=tx*TILE-camera.x,py=ty*TILE-camera.y;
        if(tx<0||ty<0||tx>=88||ty>=20*Math.max(1,Math.ceil(memories.length/4))){
          const n=hash(tx,ty);rect(px,py,TILE,TILE,n%3===0?'#203c3b':n%3===1?'#294542':'#1f3938');
          if(n%7===0)rect(px+4,py+5,3,2,'#355d50');
          continue;
        }
        const col=Math.floor(tx/22),row=Math.floor(ty/20);
        const index=row*4+(row%2===0?col:3-col);
        const pal=themes[memories[index]?.theme]||themes.park;
        const n=hash(tx,ty,index);rect(px,py,TILE,TILE,pal.floor);
        // richer ground variation: moss, little blades, pebbles, fallen petals
        if(n%4===0){rect(px+2+(n%6),py+2+((n>>3)%7),2,1,pal.a);rect(px+3+(n%6),py+3+((n>>3)%7),1,2,pal.a);}
        if(n%7===0)rect(px+8,py+3+(n%6),2,2,pal.b);
        if(n%13===0)rect(px+2,py+10,3,1,pal.edge);
        if(n%29===0)rect(px+9,py+9,2,2,'#d9b99a');
        if(memories[index]?.theme==='snow' && n%5===0)rect(px+5,py+6,2,2,'#f1f5f0');
        if(['street','cinema','bar','car','morning'].includes(memories[index]?.theme) && (tx%5===0||ty%5===0)){
          rect(px,py,TILE,1,pal.a);rect(px,py,1,TILE,pal.a);
        }
      }
    }
    // Road reveals one chapter at a time. Future branches stay hidden in mist.
    const entranceX=nodes[0].x-TILE*4.3,entranceY=nodes[0].y+TILE*.3;
    drawRoadSegment(entranceX,entranceY,nodes[0].x,nodes[0].y,false);
    for(let i=0;i<Math.min(access, nodes.length-1);i++){
      drawRoadSegment(nodes[i].x,nodes[i].y,nodes[i+1].x,nodes[i+1].y,roadRevealIndex===i && now-roadRevealStart<1800);
    }

    // Landmarks and warm garden details are visible only in reached places.
    nodes.forEach((n,i)=>{
      const x=n.x-camera.x,y=n.y-camera.y;
      if(x<-CELL_W||x>w+CELL_W||y<-CELL_H||y>h+CELL_H)return;
      if(i<=access){drawRoomAtmosphere(i,n);drawRoomDecor(i,n);}
    });

    // Everything beyond the next reachable memory is swallowed by gentle fog.
    for(let i=access+1;i<memories.length;i++)drawFogRoom(i,now);
    drawFogFrontier(access,now);

    // Memory stones and labels appear in explored territory only.
    nodes.forEach((n,i)=>{
      if(i>access)return;
      const x=n.x-camera.x,y=n.y-camera.y;
      if(x<-80||x>w+80||y<-80||y>h+80)return;
      const isVisited=visited.has(i),isCurrent=i===access;
      const pulse=(Math.sin(now/280+i)*.5+.5);
      ctx.globalAlpha=.18+pulse*.18;ctx.fillStyle=isVisited?'#f7adc8':'#ffe6b7';ctx.beginPath();ctx.ellipse(x,y-8,11+pulse*5,4+pulse,0,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
      // Stone plinth with a floating heart / star.
      rect(x-8,y-5,16,6,'#5a5556');rect(x-6,y-7,12,3,'#b49a7e');
      rect(x-4,y-17,8,8,isVisited?'#dc7fa0':'#f0cf91');rect(x-2,y-19,4,3,isVisited?'#ffc1d4':'#fff4ce');
      if(isCurrent&&!isVisited){ctx.strokeStyle=`rgba(255,238,193,${.45+.4*pulse})`;ctx.lineWidth=1;ctx.beginPath();ctx.arc(x,y-13,12+pulse*4,0,Math.PI*2);ctx.stroke();}
      const txt=`МЕСТО ${String(i+1).padStart(2,'0')}`;
      ctx.font='bold 7px monospace';ctx.textAlign='center';ctx.textBaseline='middle';
      const tw=ctx.measureText(txt).width+9;rect(x-tw/2,y-35,tw,11,'#232a3bdc');rect(x-tw/2,y-35,tw,1,'#ffffff50');
      ctx.fillStyle='#fff5e8';ctx.fillText(txt,x,y-29);
    });

    // Liza is in front and under direct control; Stepa follows beside her.
    const people=[
      {x:partner.x,y:partner.y,type:'boy',step:partner.step,moving:partner.moving,label:'СТЁПА',accent:'#8fc4bc'},
      {x:player.x,y:player.y,type:'girl',step:player.step,moving:player.moving,label:'ЛИЗА',accent:'#f2a9bf'}
    ].sort((a,b)=>a.y-b.y);
    if(state!=='finale'){
      people.forEach(person=>{
        const sx=person.x-camera.x,sy=person.y-camera.y;
        drawAvatar(sx,sy,person.type,person.step,person.moving,player.dirX);
        if(person.type==='girl')drawNameTag(sx,sy,'ЛИЗА','#f2a9bf');
      });
      // The clasp sits on top of the sprites so it remains visible at pixel scale.
      drawHandHold(now);
    }

    // Drifting fireflies in the explored part of the world.
    for(let i=0;i<18;i++){
      const hsh=hash(i,access,33),room=i%Math.max(1,access+1),n=nodes[room];
      const fx=n.x-camera.x+((hsh%155)-77)+Math.sin(now*.001+i)*7;
      const fy=n.y-camera.y+(((hsh>>>8)%125)-62)+Math.cos(now*.0013+i)*8;
      if(fx<0||fy<0||fx>w||fy>h)continue;
      const a=.2+.45*(.5+.5*Math.sin(now*.003+i*2));ctx.globalAlpha=a;
      ctx.fillStyle=i%3===0?'#ffe9b7':'#f3bfd0';ctx.fillRect(fx,fy,2,2);ctx.globalAlpha=1;
    }

    const g=ctx.createRadialGradient(w/2,h/2,Math.min(w,h)*.2,w/2,h/2,Math.max(w,h)*.75);
    g.addColorStop(0,'#00000000');g.addColorStop(1,'#13182c58');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
    if(state==='finale')drawFinaleOverlay(now);
  }

  function update(dt){
    if(state!=='game') return;
    let dx=0,dy=0;
    if(keys.has('ArrowLeft'))dx--;if(keys.has('ArrowRight'))dx++;
    if(keys.has('ArrowUp'))dy--;if(keys.has('ArrowDown'))dy++;
    dx+=joystickVector.x;dy+=joystickVector.y;
    const mag=Math.hypot(dx,dy);
    if(mag>1){dx/=mag;dy/=mag;}
    player.moving=!!(dx||dy);
    if(player.moving){
      const nx=player.x+dx*SPEED*dt,ny=player.y+dy*SPEED*dt;
      if(canEnter(nx,ny)){player.x=nx;player.y=ny;}
      else{
        // Slide along the mist boundary instead of letting the heroine pass it.
        if(canEnter(nx,player.y))player.x=nx;
        if(canEnter(player.x,ny))player.y=ny;
      }
      player.dirX=dx;player.dirY=dy;player.step+=dt*8;
    }
    player.x=Math.max(TILE*1.2,Math.min(WORLD_W-TILE*1.2,player.x));
    player.y=Math.max(TILE*1.2,Math.min(WORLD_H-TILE*1.2,player.y));
    // Stepa walks right beside Liza in the camera-facing storybook view.
    // Keeping a stable side-by-side formation makes the hand-hold readable.
    const tx=player.x+TILE*2.35;
    const ty=player.y+TILE*.08;
    const distance=Math.hypot(tx-partner.x,ty-partner.y);
    const follow=Math.min(1,dt*(distance>TILE*3?7:4.8));partner.x+=(tx-partner.x)*follow;partner.y+=(ty-partner.y)*follow;
    partner.dirX=player.dirX;partner.dirY=player.dirY;
    partner.moving=distance>TILE*.28;if(partner.moving)partner.step+=dt*7;
    const together=Math.hypot(tx-partner.x,ty-partner.y)<TILE*2.35;
    if(!player.moving&&together)handHoldTime=Math.min(1.5,handHoldTime+dt);else handHoldTime=Math.max(0,handHoldTime-dt*3);
    holdingHands=handHoldTime>.55;
    const camX=Math.max(0,Math.min(WORLD_W-viewW,player.x-viewW/2));
    const camY=Math.max(0,Math.min(WORLD_H-viewH,player.y-viewH/2));
    camera.x+=(camX-camera.x)*Math.min(1,dt*5);camera.y+=(camY-camera.y)*Math.min(1,dt*5);
    let best=null,bestDist=Infinity;
    nodes.forEach((n,i)=>{if(i>accessibleIndex())return;const d=Math.hypot(player.x-n.x,player.y-n.y);if(d<bestDist){bestDist=d;best=i;}});
    nearby=bestDist<TILE*2.7?best:null;
    interactHint.hidden=nearby===null;
    if(nearby!==null){$('interactHint').innerHTML=`<span class="hint-key">E</span><span>${visited.has(nearby)?'Вернуться к воспоминанию':'Открыть воспоминание'}</span><span class="hint-heart">♥</span>`;}
  }

  function frame(t){
    const dt=Math.min(.04,(t-lastTime)/1000||0);lastTime=t;
    if(state==='game'){update(dt);drawWorld();}
    else if(state==='intro'||state==='chat'||state==='memory'||state==='lightbox'||state==='finale'||state==='ending'){drawWorld();}
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Start with the chat sequence as requested; the world appears after "А потом…".
  showScreen('introScreen');
  updateProgress();
  syncMusicButtons();
})();
