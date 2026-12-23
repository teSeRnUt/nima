(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // UI elements
  const hud = document.getElementById('hud');
  const startOverlay = document.getElementById('startOverlay');
  const overOverlay = document.getElementById('overOverlay');
  const startBtn = document.getElementById('startBtn');
  const retryBtn = document.getElementById('retryBtn');

  const scoreVal = document.getElementById('scoreVal');
  const bestVal = document.getElementById('bestVal');
  const killsVal = document.getElementById('killsVal');
  const comboVal = document.getElementById('comboVal');
  const silkBar = document.getElementById('silkBar');
  const dashBar = document.getElementById('dashBar');

  const finalScore = document.getElementById('finalScore');
  const finalKills = document.getElementById('finalKills');
  const finalBest = document.getElementById('finalBest');
  const overReason = document.getElementById('overReason');

  let W = window.innerWidth;
  let H = window.innerHeight;

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * window.devicePixelRatio);
    canvas.height = Math.floor(H * window.devicePixelRatio);
    ctx.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  // --- Sound Engine (Web Audio API, no external files needed) ---
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
  }

  function playTone(freq, endFreq, dur, type = 'sine', vol = 0.08) {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  // --- Input ---
  const keys = { jump: false, dive: false };
  let justPressedJump = false;

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      if (!keys.jump) justPressedJump = true;
      keys.jump = true;
      if (state === 'playing') e.preventDefault();
    }
    if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      keys.dive = true;
    }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE' || e.code === 'KeyK') {
      if (state === 'playing') triggerStrike();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') keys.jump = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.dive = false;
  });

  canvas.addEventListener('mousedown', (e) => {
    if (state !== 'playing') return;
    ensureAudio();
    if (e.button === 2) {
      triggerStrike();
    } else {
      justPressedJump = true;
      keys.jump = true;
    }
  });
  window.addEventListener('mouseup', () => { keys.jump = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Touch support
  canvas.addEventListener('touchstart', (e) => {
    if (state !== 'playing') return;
    ensureAudio();
    if (e.touches.length >= 2) {
      triggerStrike();
    } else {
      justPressedJump = true;
      keys.jump = true;
    }
  }, { passive: true });
  window.addEventListener('touchend', () => { keys.jump = false; });

  // --- Game State ---
  let state = 'start'; // start | playing | over
  let best = Number(localStorage.getItem('silk_serpent_best') || 0);
  bestVal.textContent = best;

  let camX = 0;
  let score = 0;
  let kills = 0;
  let combo = 0;
  let comboTimer = 0;
  let shake = 0;
  let time = 0;

  // Player (Serpent)
  const player = {
    x: 200,
    y: 260,
    vx: 310,
    vy: 0,
    radius: 13,
    grounded: false,
    silk: 100,
    maxSilk: 100,
    dashCd: 0,
    maxDashCd: 1.05,
    strikeTimer: 0,
    segments: [],
    targetLen: 16
  };

  // World arrays
  let islands = [];
  let orbs = [];
  let enemies = [];
  let projectiles = [];
  let slashes = [];
  let particles = [];
  let stars = [];
  let lastIslandEnd = 0;

  function initStars() {
    stars = [];
    for (let i = 0; i < 90; i++) {
      stars.push({
        x: Math.random() * 2000,
        y: Math.random() * 0.72,
        r: Math.random() * 1.8 + 0.4,
        twinkle: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.08 + 0.02
      });
    }
  }
  initStars();

  // Terrain generation: rolling hills separated by landless sky gaps
  function addIsland(startX, width, baseY, amp, freq) {
    const island = {
      startX,
      endX: startX + width,
      width,
      baseY,
      amp,
      freq,
      phase: Math.random() * Math.PI * 2
    };
    islands.push(island);

    // Spawn luminous spirit orbs along the ridge
    const orbCount = Math.floor(width / 220);
    for (let i = 1; i < orbCount; i++) {
      const ox = startX + i * 220 + (Math.random() - 0.5) * 60;
      const oy = getIslandY(island, ox) - 38 - Math.random() * 55;
      orbs.push({ x: ox, y: oy, r: 7, collected: false, bob: Math.random() * 6 });
    }

    // Spawn sentinel wisps / crystal thorns on longer islands
    if (width > 650 && startX > 500) {
      const enemyCount = Math.floor(width / 520);
      for (let i = 0; i < enemyCount; i++) {
        const ex = startX + 300 + i * 480 + (Math.random() - 0.5) * 100;
        const ey = getIslandY(island, ex) - 36;
        if (Math.random() < 0.6) {
          enemies.push({
            type: 'wisp',
            x: ex,
            y: ey - 50 - Math.random() * 80,
            baseY: ey - 50 - Math.random() * 80,
            r: 18,
            hp: 1,
            phase: Math.random() * Math.PI * 2,
            shootCd: 1.6 + Math.random() * 1.4
          });
        } else {
          enemies.push({
            type: 'crystal',
            x: ex,
            y: getIslandY(island, ex) - 22,
            r: 20,
            hp: 1,
            phase: Math.random() * 6
          });
        }
      }
    }
    lastIslandEnd = island.endX;
  }

  function getIslandY(isl, x) {
    const local = x - isl.startX;
    // Gently curve the edges down so hills feel natural
    const edgeFade = Math.min(1, local / 140, (isl.endX - x) / 140);
    const wave =
      Math.sin(local * isl.freq + isl.phase) * isl.amp +
      Math.sin(local * isl.freq * 0.45) * (isl.amp * 0.4);
    return isl.baseY + wave * edgeFade;
  }

  function getIslandSlope(isl, x) {
    const d = 4;
    return (getIslandY(isl, x + d) - getIslandY(isl, x - d)) / (d * 2);
  }

  function getTerrainAt(x) {
    for (let i = 0; i < islands.length; i++) {
      const isl = islands[i];
      if (x >= isl.startX && x <= isl.endX) {
        return { y: getIslandY(isl, x), slope: getIslandSlope(isl, x), island: isl };
      }
    }
    return null;
  }

  function ensureWorld() {
    while (lastIslandEnd < player.x + W + 1200) {
      const gap = 210 + Math.random() * 240; // landless sky area to fly across
      const startX = lastIslandEnd + gap;
      const width = 560 + Math.random() * 900;
      const baseY = H * (0.56 + (Math.random() - 0.45) * 0.2);
      const amp = 42 + Math.random() * 48;
      const freq = 0.004 + Math.random() * 0.003;

      // Spawn floating orbs & sky wisps in the landless gap
      const midGap = lastIslandEnd + gap * 0.5;
      orbs.push({ x: midGap, y: baseY - 120 - Math.random() * 60, r: 7, collected: false, bob: Math.random() * 6 });
      if (Math.random() < 0.72) {
        enemies.push({
          type: 'wisp',
          x: midGap + (Math.random() - 0.5) * 80,
          y: baseY - 105 - Math.random() * 70,
          baseY: baseY - 105 - Math.random() * 70,
          r: 18,
          hp: 1,
          phase: Math.random() * Math.PI * 2,
          shootCd: 1.5 + Math.random() * 1.2
        });
      }

      addIsland(startX, width, baseY, amp, freq);
    }

    // Prune behind camera
    const cutoff = camX - 400;
    islands = islands.filter(i => i.endX > cutoff);
    orbs = orbs.filter(o => o.x > cutoff && !o.collected);
    enemies = enemies.filter(e => e.x > cutoff && e.hp > 0);
    projectiles = projectiles.filter(p => p.x > cutoff && p.x < camX + W + 200);
  }

  function spawnParticles(x, y, color, count = 10, speed = 180) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.3 + Math.random() * 0.9) * speed;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        r: Math.random() * 3.5 + 1.5,
        color
      });
    }
  }

  function triggerStrike() {
    if (player.dashCd > 0) return;
    player.dashCd = player.maxDashCd;
    player.strikeTimer = 0.22;
    player.vx = Math.max(player.vx + 220, 620);
    player.silk = Math.min(player.maxSilk, player.silk + 10);
    shake = Math.max(shake, 6);

    slashes.push({
      x: player.x + 28,
      y: player.y,
      r: 72,
      life: 0.22,
      maxLife: 0.22
    });

    spawnParticles(player.x + 15, player.y, '#7be0d6', 14, 240);
    playTone(580, 180, 0.16, 'triangle', 0.11);
  }

  function resetGame() {
    islands = [];
    orbs = [];
    enemies = [];
    projectiles = [];
    slashes = [];
    particles = [];

    player.x = 200;
    player.y = H * 0.48;
    player.vx = 320;
    player.vy = 0;
    player.grounded = false;
    player.silk = 100;
    player.dashCd = 0;
    player.strikeTimer = 0;
    player.targetLen = 16;
    player.segments = [];
    for (let i = 0; i < player.targetLen; i++) {
      player.segments.push({ x: player.x - i * 9, y: player.y });
    }

    camX = 0;
    score = 0;
    kills = 0;
    combo = 0;
    comboTimer = 0;
    shake = 0;

    // Starting safe ridge
    addIsland(-100, 1250, H * 0.62, 34, 0.004);
    ensureWorld();
  }

  function endGame(reason) {
    state = 'over';
    hud.classList.add('hidden');
    overOverlay.classList.remove('hidden');
    overReason.textContent = reason;
    if (score > best) {
      best = score;
      localStorage.setItem('silk_serpent_best', String(best));
    }
    finalScore.textContent = score;
    finalKills.textContent = kills;
    finalBest.textContent = best;
    bestVal.textContent = best;
    playTone(220, 65, 0.35, 'sawtooth', 0.09);
  }

  startBtn.addEventListener('click', () => {
    ensureAudio();
    startOverlay.classList.add('hidden');
    overOverlay.classList.add('hidden');
    hud.classList.remove('hidden');
    resetGame();
    state = 'playing';
  });

  retryBtn.addEventListener('click', () => {
    ensureAudio();
    overOverlay.classList.add('hidden');
    hud.classList.remove('hidden');
    resetGame();
    state = 'playing';
  });

  // --- Update Loop ---
  let lastT = performance.now();

  function update(dt) {
    time += dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 28);

    if (state !== 'playing') {
      justPressedJump = false;
      return;
    }

    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) combo = 0;
    }

    if (player.dashCd > 0) player.dashCd = Math.max(0, player.dashCd - dt);
    if (player.strikeTimer > 0) player.strikeTimer = Math.max(0, player.strikeTimer - dt);

    // Base forward cruise speed grows gently with distance
    const baseCruise = Math.min(540, 320 + score * 0.045);
    player.vx += (baseCruise - player.vx) * Math.min(1, dt * 1.4);

    // Gravity & Diving
    const gravity = keys.dive ? 1850 : 980;
    player.vy += gravity * dt;

    // Ground / Hill physics
    const terrain = getTerrainAt(player.x);
    if (terrain && player.y + player.radius >= terrain.y && player.vy >= -40) {
      player.y = terrain.y - player.radius;
      player.grounded = true;
      player.silk = Math.min(player.maxSilk, player.silk + dt * 52);

      // Slope momentum (downhill speeds you up, uphill slows slightly)
      const slopeBoost = terrain.slope * (keys.dive ? 780 : 380);
      player.vx = Math.max(250, Math.min(720, player.vx + slopeBoost * dt));

      // Follow slope velocity smoothly
      player.vy = terrain.slope * player.vx;

      if (justPressedJump) {
        player.vy = Math.min(-480, terrain.slope * player.vx - 440);
        player.grounded = false;
        spawnParticles(player.x, terrain.y, '#ffd194', 8, 130);
        playTone(300, 520, 0.12, 'sine', 0.07);
      } else if (Math.random() < 0.35) {
        particles.push({
          x: player.x - 6,
          y: terrain.y,
          vx: -player.vx * 0.25 + (Math.random() - 0.5) * 40,
          vy: -Math.random() * 60,
          life: 0.28,
          maxLife: 0.28,
          r: 2.2,
          color: 'rgba(255, 209, 148, 0.7)'
        });
      }
    } else {
      player.grounded = false;
      // Air / Landless area: Silk Serpent Flight!
      if (keys.jump && player.silk > 0) {
        if (justPressedJump) {
          player.vy = Math.min(player.vy, -260) - 180;
          player.silk = Math.max(0, player.silk - 9);
          spawnParticles(player.x, player.y + 8, '#ff9d6e', 7, 110);
          playTone(360, 620, 0.1, 'sine', 0.06);
        } else {
          // Smooth upward glide / hover thrust
          player.vy -= 1420 * dt;
          if (player.vy < -320) player.vy = -320;
          player.silk = Math.max(0, player.silk - 28 * dt);
        }
      }
      // Gentle silk regen cap when gliding isn't held
      if (!keys.jump) {
        player.silk = Math.min(player.maxSilk, player.silk + dt * 6);
      }
    }

    justPressedJump = false;

    // Move player
    player.x += player.vx * dt;
    player.y += player.vy * dt;

    // Soft ceiling
    if (player.y < 36) {
      player.y = 36;
      if (player.vy < 0) player.vy = 0;
    }

    // Fall into the misty abyss
    if (player.y > H + 80) {
      endGame('Lost to the misty abyss');
      return;
    }

    // Update trailing rope-physics snake body
    player.segments[0].x = player.x;
    player.segments[0].y = player.y;
    const segDist = 9.5;
    for (let i = 1; i < player.segments.length; i++) {
      const prev = player.segments[i - 1];
      const curr = player.segments[i];
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const d = Math.hypot(dx, dy) || 0.001;
      curr.x = prev.x + (dx / d) * segDist;
      curr.y = prev.y + (dy / d) * segDist;
    }
    while (player.segments.length < player.targetLen) {
      const last = player.segments[player.segments.length - 1];
      player.segments.push({ x: last.x, y: last.y });
    }

    // Camera follows smoothly with look-ahead
    camX = player.x - Math.min(W * 0.28, 280);
    score = Math.max(score, Math.floor((player.x - 200) / 12));

    // Orbs collection
    for (const o of orbs) {
      if (o.collected) continue;
      const oy = o.y + Math.sin(time * 4 + o.bob) * 6;
      if (Math.hypot(player.x - o.x, player.y - oy) < player.radius + o.r + 12) {
        o.collected = true;
        player.silk = Math.min(player.maxSilk, player.silk + 24);
        player.targetLen = Math.min(34, player.targetLen + 1);
        score += 15;
        spawnParticles(o.x, oy, '#ffd194', 10, 150);
        playTone(680, 960, 0.1, 'sine', 0.06);
      }
    }

    // Slashes (combat wave)
    for (let i = slashes.length - 1; i >= 0; i--) {
      const s = slashes[i];
      s.x = player.x + 30;
      s.y = player.y;
      s.life -= dt;
      if (s.life <= 0) slashes.splice(i, 1);
    }

    // Enemies
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      if (e.type === 'wisp') {
        e.y = e.baseY + Math.sin(time * 3 + e.phase) * 28;
        // Fire dark bolt when on screen
        if (e.x > camX + 120 && e.x < camX + W + 40) {
          e.shootCd -= dt;
          if (e.shootCd <= 0) {
            e.shootCd = 2.3;
            const dx = player.x - e.x;
            const dy = player.y - e.y;
            const d = Math.hypot(dx, dy) || 1;
            projectiles.push({
              x: e.x,
              y: e.y,
              vx: (dx / d) * 260,
              vy: (dy / d) * 260,
              r: 6
            });
          }
        }
      }

      // Check hit by Silk Needle Strike
      let slain = false;
      if (player.strikeTimer > 0) {
        if (Math.hypot(player.x + 28 - e.x, player.y - e.y) < 76 + e.r) {
          slain = true;
        }
      }

      if (slain) {
        e.hp = 0;
        kills++;
        combo++;
        comboTimer = 3.2;
        score += 50 * combo;
        player.silk = Math.min(player.maxSilk, player.silk + 28);
        player.dashCd = Math.max(0, player.dashCd - 0.55); // chain strikes!
        shake = Math.max(shake, 10);
        spawnParticles(e.x, e.y, e.type === 'wisp' ? '#ff6b81' : '#7be0d6', 20, 260);
        playTone(440, 880, 0.14, 'square', 0.06);
        continue;
      }

      // Player collision with enemy
      if (Math.hypot(player.x - e.x, player.y - e.y) < player.radius + e.r - 4) {
        endGame(e.type === 'wisp' ? 'Struck by a sentinel wisp' : 'Shattered on a thorn crystal');
        return;
      }
    }

    // Enemy projectiles
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Deflect/destroy projectiles with strike!
      if (player.strikeTimer > 0 && Math.hypot(player.x + 26 - p.x, player.y - p.y) < 74) {
        spawnParticles(p.x, p.y, '#7be0d6', 8, 150);
        projectiles.splice(i, 1);
        continue;
      }

      if (Math.hypot(player.x - p.x, player.y - p.y) < player.radius + p.r - 2) {
        endGame('Hit by a void bolt');
        return;
      }
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    ensureWorld();

    // Update HUD
    scoreVal.textContent = score;
    killsVal.textContent = kills;
    comboVal.textContent = combo > 1 ? `${combo}x CHAIN` : '';
    silkBar.style.width = `${(player.silk / player.maxSilk) * 100}%`;
    dashBar.style.width = `${((player.maxDashCd - player.dashCd) / player.maxDashCd) * 100}%`;
  }

  // --- Rendering (Twilight Silksong + Alto's Odyssey Vibe) ---
  function drawMountainLayer(parallax, baseY, amp, freq, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W + 40; x += 32) {
      const wx = x + camX * parallax;
      const y =
        baseY +
        Math.sin(wx * freq) * amp +
        Math.sin(wx * freq * 0.43 + 1.2) * (amp * 0.5);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  }

  function render() {
    // 1. Twilight Gradient Sky
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0f0c24');
    sky.addColorStop(0.5, '#2b1b3d');
    sky.addColorStop(0.82, '#69344c');
    sky.addColorStop(1, '#c86452');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // 2. Distant Sun / Moon Halo
    const sunX = W * 0.72;
    const sunY = H * 0.34;
    const halo = ctx.createRadialGradient(sunX, sunY, 18, sunX, sunY, 220);
    halo.addColorStop(0, 'rgba(255, 224, 178, 0.95)');
    halo.addColorStop(0.22, 'rgba(255, 160, 110, 0.45)');
    halo.addColorStop(1, 'rgba(255, 120, 90, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 220, 0, Math.PI * 2);
    ctx.fill();

    // 3. Stars
    for (const s of stars) {
      const sx = ((s.x - camX * s.speed) % (W + 40) + (W + 40)) % (W + 40) - 20;
      const sy = s.y * H;
      const alpha = 0.35 + 0.5 * Math.sin(time * 2 + s.twinkle);
      ctx.fillStyle = `rgba(255, 240, 220, ${alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Parallax Silhouettes
    drawMountainLayer(0.08, H * 0.55, 58, 0.0022, 'rgba(32, 20, 48, 0.65)');
    drawMountainLayer(0.18, H * 0.67, 46, 0.0034, 'rgba(22, 14, 34, 0.85)');

    ctx.save();
    const sx = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    const sy = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    ctx.translate(-camX + sx, sy);

    // 5. Floating Hills / Terrain
    for (const isl of islands) {
      const grad = ctx.createLinearGradient(0, isl.baseY - 60, 0, H);
      grad.addColorStop(0, '#1f162b');
      grad.addColorStop(0.55, '#120d1d');
      grad.addColorStop(1, '#090611');
      ctx.fillStyle = grad;

      ctx.beginPath();
      ctx.moveTo(isl.startX, H + 40);
      for (let x = isl.startX; x <= isl.endX; x += 18) {
        ctx.lineTo(x, getIslandY(isl, x));
      }
      ctx.lineTo(isl.endX, H + 40);
      ctx.closePath();
      ctx.fill();

      // Warm rim light on hill crest
      ctx.strokeStyle = 'rgba(255, 190, 130, 0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = isl.startX; x <= isl.endX; x += 18) {
        const y = getIslandY(isl, x);
        if (x === isl.startX) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // 6. Spirit Orbs
    for (const o of orbs) {
      if (o.collected) continue;
      const oy = o.y + Math.sin(time * 4 + o.bob) * 6;
      const g = ctx.createRadialGradient(o.x, oy, 1, o.x, oy, 18);
      g.addColorStop(0, 'rgba(255, 244, 214, 1)');
      g.addColorStop(0.4, 'rgba(255, 180, 108, 0.65)');
      g.addColorStop(1, 'rgba(255, 140, 80, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(o.x, oy, 18, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. Enemies
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      if (e.type === 'wisp') {
        const glow = ctx.createRadialGradient(e.x, e.y, 2, e.x, e.y, 32);
        glow.addColorStop(0, 'rgba(255, 120, 145, 0.95)');
        glow.addColorStop(0.45, 'rgba(220, 60, 100, 0.45)');
        glow.addColorStop(1, 'rgba(220, 60, 100, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 32, 0, Math.PI * 2);
        ctx.fill();

        // Mask core
        ctx.fillStyle = '#fff1f3';
        ctx.beginPath();
        ctx.arc(e.x, e.y, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#240b18';
        ctx.beginPath();
        ctx.arc(e.x - 4, e.y - 2, 2.5, 0, Math.PI * 2);
        ctx.arc(e.x + 3, e.y - 2, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Thorn Crystal
        ctx.fillStyle = '#ff5e78';
        ctx.beginPath();
        ctx.moveTo(e.x, e.y - 28);
        ctx.lineTo(e.x + 15, e.y + 18);
        ctx.lineTo(e.x - 15, e.y + 18);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ffd6dc';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // 8. Enemy Projectiles
    for (const p of projectiles) {
      ctx.fillStyle = '#ff5e78';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff0f3';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    // 9. Silk Serpent Body
    for (let i = player.segments.length - 1; i >= 0; i--) {
      const seg = player.segments[i];
      const t = 1 - i / player.segments.length;
      const r = 3 + t * (player.radius - 2);
      const isStriking = player.strikeTimer > 0;
      ctx.fillStyle = isStriking
        ? `rgba(123, 224, 214, ${0.35 + t * 0.65})`
        : `rgba(${Math.round(255)}, ${Math.round(140 + t * 90)}, ${Math.round(105 + t * 70)}, ${0.4 + t * 0.6})`;
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Head glow & eyes
    const angle = Math.atan2(player.vy, player.vx);
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(angle);
    ctx.fillStyle = player.strikeTimer > 0 ? '#d9fffb' : '#fff5e4';
    ctx.beginPath();
    ctx.ellipse(2, 0, 15, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    // Little silk crest/horns
    ctx.strokeStyle = player.strikeTimer > 0 ? '#7be0d6' : '#ff9d6e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-4, -8);
    ctx.lineTo(-18, -15);
    ctx.moveTo(-4, 8);
    ctx.lineTo(-18, 15);
    ctx.stroke();
    // Eye
    ctx.fillStyle = '#1b1129';
    ctx.beginPath();
    ctx.arc(8, -3, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 10. Silk Needle Strike Arc
    for (const s of slashes) {
      const a = s.life / s.maxLife;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.strokeStyle = `rgba(190, 255, 248, ${a})`;
      ctx.lineWidth = 10 * a;
      ctx.beginPath();
      ctx.arc(0, 0, s.r * (1.15 - a * 0.2), -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
      ctx.restore();
    }

    // 11. Particles
    for (const pt of particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // 12. Bottom Mist Glow
    const mist = ctx.createLinearGradient(0, H - 120, 0, H);
    mist.addColorStop(0, 'rgba(200, 100, 82, 0)');
    mist.addColorStop(1, 'rgba(20, 10, 28, 0.72)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, H - 120, W, 120);
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  resetGame();
  requestAnimationFrame(loop);
})();
