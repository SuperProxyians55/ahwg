import { useRef, useEffect, useState, useCallback } from 'react';

// Types
interface Vec2 {
  x: number;
  y: number;
}

interface Puck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxSpeed: number;
  spin: number; // angular velocity for visual spin
}

interface Paddle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  color: string;
  life: number;
  maxLife: number;
}

interface TrailParticle {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  life: number;
  color: string;
}

interface ShockwaveParticle {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

type Difficulty = 'easy' | 'medium' | 'hard';

const DIFFICULTIES: Record<Difficulty, { speed: number; reaction: number; predict: number; error: number }> = {
  easy: { speed: 0.025, reaction: 0.04, predict: 0.3, error: 40 },
  medium: { speed: 0.04, reaction: 0.06, predict: 0.6, error: 20 },
  hard: { speed: 0.06, reaction: 0.09, predict: 0.85, error: 8 },
};

const PUCK_RADIUS_RATIO = 0.035;
const PADDLE_RADIUS_RATIO = 0.055;
const GOAL_WIDTH_RATIO = 0.3;

// Physics constants
const FRICTION = 0.997; // very low friction - puck keeps moving
const WALL_BOUNCE = 0.95; // walls preserve most energy
const HIT_BOOST = 1.8; // multiplier for paddle velocity transfer
const MIN_HIT_SPEED = 3; // minimum puck speed after paddle hit
const MAX_PUCK_SPEED_RATIO = 0.035; // max speed as ratio of canvas width
const PADDLE_SMOOTHING = 0.35; // how fast paddle follows mouse
const VELOCITY_TRANSFER = 0.75; // how much paddle velocity transfers to puck
const ANGULAR_INFLUENCE = 0.4; // offset from center affects angle

function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const animFrameRef = useRef<number>(0);

  const [playerScore, setPlayerScore] = useState(0);
  const [aiScore, setAiScore] = useState(0);
  const [paused, setPaused] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [highScore, setHighScore] = useState(() =>
    parseInt(localStorage.getItem('airHockeyHighScore') || '0')
  );
  const [gamesPlayed, setGamesPlayed] = useState(() =>
    parseInt(localStorage.getItem('airHockeyGamesPlayed') || '0')
  );
  const [goalFlash, setGoalFlash] = useState<'player' | 'ai' | null>(null);
  const [lastHitPower, setLastHitPower] = useState(0);

  // Game state refs
  const gameStateRef = useRef({
    paused: false,
    playerScore: 0,
    aiScore: 0,
    difficulty: 'medium' as Difficulty,
    goalScored: false,
    goalTimer: 0,
    particles: [] as Particle[],
    trailParticles: [] as TrailParticle[],
    shockwaves: [] as ShockwaveParticle[],
    hitPower: 0,
    screenShake: { x: 0, y: 0, intensity: 0 },
  });

  const puckRef = useRef<Puck>({ x: 0, y: 0, vx: 0, vy: 0, radius: 0, maxSpeed: 0, spin: 0 });
  const playerPaddleRef = useRef<Paddle>({ x: 0, y: 0, prevX: 0, prevY: 0, vx: 0, vy: 0, radius: 0 });
  const aiPaddleRef = useRef<Paddle>({ x: 0, y: 0, prevX: 0, prevY: 0, vx: 0, vy: 0, radius: 0 });
  const mousePosRef = useRef<Vec2>({ x: 0, y: 0 });
  const canvasSizeRef = useRef({ w: 0, h: 0 });

  const setCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const maxW = Math.min(420, window.innerWidth - 30);
    const maxH = Math.min(620, window.innerHeight - 250);
    const ratio = 2 / 3;

    let w = maxW;
    let h = w / ratio;

    if (h > maxH) {
      h = maxH;
      w = h * ratio;
    }

    canvas.width = w;
    canvas.height = h;
    canvasSizeRef.current = { w, h };
  }, []);

  const initGame = useCallback(() => {
    const { w, h } = canvasSizeRef.current;
    const pr = w * PUCK_RADIUS_RATIO;
    const pdr = w * PADDLE_RADIUS_RATIO;

    puckRef.current = {
      x: w / 2,
      y: h / 2,
      vx: (Math.random() - 0.5) * 2,
      vy: (Math.random() > 0.5 ? 1 : -1) * 2,
      radius: pr,
      maxSpeed: w * MAX_PUCK_SPEED_RATIO,
      spin: 0,
    };

    playerPaddleRef.current = {
      x: w / 2,
      y: h * 0.82,
      prevX: w / 2,
      prevY: h * 0.82,
      vx: 0,
      vy: 0,
      radius: pdr,
    };

    aiPaddleRef.current = {
      x: w / 2,
      y: h * 0.18,
      prevX: w / 2,
      prevY: h * 0.18,
      vx: 0,
      vy: 0,
      radius: pdr,
    };

    mousePosRef.current = { x: w / 2, y: h * 0.82 };

    gameStateRef.current.particles = [];
    gameStateRef.current.trailParticles = [];
    gameStateRef.current.shockwaves = [];
    gameStateRef.current.goalScored = false;
    gameStateRef.current.goalTimer = 0;
    gameStateRef.current.hitPower = 0;
    gameStateRef.current.screenShake = { x: 0, y: 0, intensity: 0 };
  }, []);

  const resetPuck = useCallback((direction: number) => {
    const { w, h } = canvasSizeRef.current;
    puckRef.current.x = w / 2;
    puckRef.current.y = h / 2;
    puckRef.current.vx = (Math.random() - 0.5) * 2;
    puckRef.current.vy = direction * 2.5;
    puckRef.current.spin = 0;
  }, []);

  const addParticles = useCallback((x: number, y: number, color: string, count: number, speedMult = 1) => {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (Math.random() * 4 + 2) * speedMult;
      const life = 20 + Math.random() * 15;
      gameStateRef.current.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: Math.random() * 3 + 1,
        alpha: 1,
        color,
        life,
        maxLife: life,
      });
    }
  }, []);

  const addShockwave = useCallback((x: number, y: number, color: string, maxRadius: number) => {
    gameStateRef.current.shockwaves.push({
      x, y,
      radius: 5,
      maxRadius,
      alpha: 0.8,
      color,
    });
  }, []);

  const addScreenShake = useCallback((intensity: number) => {
    gameStateRef.current.screenShake.intensity = Math.min(
      gameStateRef.current.screenShake.intensity + intensity,
      8
    );
  }, []);

  // Enhanced paddle collision with vector-based momentum transfer
  const checkPaddleCollision = useCallback((paddle: Paddle, isPlayer: boolean) => {
    const puck = puckRef.current;
    const dx = puck.x - paddle.x;
    const dy = puck.y - paddle.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const minDist = puck.radius + paddle.radius;

    if (dist < minDist && dist > 0) {
      // Separate objects
      const overlap = minDist - dist;
      const nx = dx / dist;
      const ny = dy / dist;
      puck.x += nx * overlap;
      puck.y += ny * overlap;

      // Calculate collision normal (from paddle center to puck center)
      const collisionAngle = Math.atan2(dy, dx);

      // --- VECTOR-BASED MOMENTUM TRANSFER ---
      // Get paddle velocity (how fast the paddle is moving)
      const paddleSpeed = Math.sqrt(paddle.vx * paddle.vx + paddle.vy * paddle.vy);

      // Base puck speed from its current velocity
      const puckSpeed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);

      // Direction away from paddle (collision normal)
      const deflectX = nx;
      const deflectY = ny;

      // Angular influence: offset from paddle center creates sideways deflection
      const contactOffsetX = (puck.x - paddle.x) / minDist;
      const contactOffsetY = (puck.y - paddle.y) / minDist;
      // Perpendicular to the normal for angular effect
      const perpX = -ny;
      const perpY = nx;
      const angularOffset = contactOffsetX * perpX + contactOffsetY * perpY;

      // Transfer paddle velocity vector to puck
      // The paddle's velocity gets projected onto the collision direction
      const paddleVelDotNormal = paddle.vx * nx + paddle.vy * ny;
      const paddleVelDotPerp = paddle.vx * perpX + paddle.vy * perpY;

      // New puck velocity = deflection direction * (current speed + paddle impact)
      // Plus angular component from where on the paddle it was hit
      const impactSpeed = Math.max(paddleVelDotNormal, 0) * VELOCITY_TRANSFER;
      const angularComponent = paddleVelDotPerp * ANGULAR_INFLUENCE + angularOffset * paddleSpeed * 0.3;

      // Combine: base deflection + paddle momentum + angular spin
      const baseSpeed = Math.max(puckSpeed * 0.6, MIN_HIT_SPEED);
      const totalSpeed = baseSpeed + impactSpeed * HIT_BOOST;

      // Apply spin from paddle movement
      puck.spin = angularComponent * 0.15 + (paddle.vx * ny - paddle.vy * nx) * 0.02;

      puck.vx = deflectX * totalSpeed + perpX * angularComponent;
      puck.vy = deflectY * totalSpeed + perpY * angularComponent;

      // Ensure minimum speed after hit
      const finalSpeed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);
      if (finalSpeed < MIN_HIT_SPEED) {
        puck.vx = (puck.vx / (finalSpeed || 1)) * MIN_HIT_SPEED;
        puck.vy = (puck.vy / (finalSpeed || 1)) * MIN_HIT_SPEED;
      }

      // Clamp to max speed (but allow brief overshoot for power hits)
      const overMax = finalSpeed > puck.maxSpeed * 1.3;
      if (overMax) {
        const dampen = (puck.maxSpeed * 1.3) / finalSpeed;
        puck.vx *= dampen;
        puck.vy *= dampen;
      }

      // Calculate hit power for visual effects
      const hitPower = paddleSpeed * 0.5 + impactSpeed;
      gameStateRef.current.hitPower = hitPower;
      setLastHitPower(Math.min(hitPower, 20));

      // Visual effects based on hit intensity
      const particleCount = Math.min(Math.floor(5 + hitPower * 3), 25);
      const particleSpeed = 1 + hitPower * 0.3;
      addParticles(
        puck.x - nx * puck.radius,
        puck.y - ny * puck.radius,
        isPlayer ? '#00d2ff' : '#ff6b6b',
        particleCount,
        particleSpeed
      );

      // Shockwave for powerful hits
      if (hitPower > 3) {
        addShockwave(
          puck.x - nx * puck.radius,
          puck.y - ny * puck.radius,
          isPlayer ? '#00d2ff' : '#ff6b6b',
          30 + hitPower * 5
        );
      }

      // Screen shake for very powerful hits
      if (hitPower > 5) {
        addScreenShake(hitPower * 0.4);
      }
    }
  }, [addParticles, addShockwave, addScreenShake]);

  const updatePuck = useCallback(() => {
    const gs = gameStateRef.current;
    if (gs.goalScored) return;

    const { w, h } = canvasSizeRef.current;
    const puck = puckRef.current;
    const goalWidth = w * GOAL_WIDTH_RATIO;
    const goalLeft = (w - goalWidth) / 2;
    const goalRight = goalLeft + goalWidth;

    // Apply spin as slight curve (Magnus effect simulation)
    if (Math.abs(puck.spin) > 0.001) {
      const speed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);
      if (speed > 0.5) {
        // Perpendicular force from spin
        const perpX = -puck.vy / speed;
        const perpY = puck.vx / speed;
        puck.vx += perpX * puck.spin * 0.3;
        puck.vy += perpY * puck.spin * 0.3;
      }
      // Spin decays
      puck.spin *= 0.98;
    }

    // Very light friction
    puck.vx *= FRICTION;
    puck.vy *= FRICTION;

    // Speed limit (soft cap - allows brief overshoot)
    const speed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);
    if (speed > puck.maxSpeed) {
      const excess = speed - puck.maxSpeed;
      const dampen = (puck.maxSpeed + excess * 0.1) / speed;
      puck.vx *= dampen;
      puck.vy *= dampen;
    }

    puck.x += puck.vx;
    puck.y += puck.vy;

    // Wall collisions with energy preservation
    if (puck.x - puck.radius < 0) {
      puck.x = puck.radius;
      puck.vx = Math.abs(puck.vx) * WALL_BOUNCE;
      puck.spin += puck.vy * 0.02; // walls add spin
      addParticles(puck.x, puck.y, '#7b2ff7', 4, 0.8);
      if (speed > 5) addScreenShake(speed * 0.2);
    }
    if (puck.x + puck.radius > w) {
      puck.x = w - puck.radius;
      puck.vx = -Math.abs(puck.vx) * WALL_BOUNCE;
      puck.spin -= puck.vy * 0.02;
      addParticles(puck.x, puck.y, '#7b2ff7', 4, 0.8);
      if (speed > 5) addScreenShake(speed * 0.2);
    }

    // Top wall (AI goal)
    if (puck.y - puck.radius < 0) {
      if (puck.x > goalLeft && puck.x < goalRight) {
        gs.goalScored = true;
        gs.goalTimer = 60;
        gs.playerScore++;
        setPlayerScore(gs.playerScore);
        setGoalFlash('player');
        setTimeout(() => setGoalFlash(null), 600);
        if (gs.playerScore > highScore) {
          setHighScore(gs.playerScore);
          localStorage.setItem('airHockeyHighScore', gs.playerScore.toString());
        }
        // Goal explosion
        addParticles(puck.x, puck.y, '#00d2ff', 30, 2);
        addShockwave(puck.x, puck.y, '#00d2ff', 80);
        addScreenShake(6);
        return;
      } else {
        puck.y = puck.radius;
        puck.vy = Math.abs(puck.vy) * WALL_BOUNCE;
        addParticles(puck.x, puck.y, '#7b2ff7', 4, 0.8);
      }
    }

    // Bottom wall (Player goal)
    if (puck.y + puck.radius > h) {
      if (puck.x > goalLeft && puck.x < goalRight) {
        gs.goalScored = true;
        gs.goalTimer = 60;
        gs.aiScore++;
        setAiScore(gs.aiScore);
        setGoalFlash('ai');
        setTimeout(() => setGoalFlash(null), 600);
        addParticles(puck.x, puck.y, '#ff6b6b', 30, 2);
        addShockwave(puck.x, puck.y, '#ff6b6b', 80);
        addScreenShake(6);
        return;
      } else {
        puck.y = h - puck.radius;
        puck.vy = -Math.abs(puck.vy) * WALL_BOUNCE;
        addParticles(puck.x, puck.y, '#7b2ff7', 4, 0.8);
      }
    }

    // Paddle collisions
    checkPaddleCollision(playerPaddleRef.current, true);
    checkPaddleCollision(aiPaddleRef.current, false);

    // Trail particles based on speed
    const currentSpeed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);
    if (currentSpeed > 1) {
      const trailColor = currentSpeed > 8 ? '#ff6b6b' : currentSpeed > 5 ? '#ffa500' : '#ffffff';
      gs.trailParticles.push({
        x: puck.x,
        y: puck.y,
        radius: puck.radius * (0.3 + currentSpeed * 0.03),
        alpha: Math.min(0.5, currentSpeed * 0.05),
        life: 10 + currentSpeed,
        color: trailColor,
      });
    }
  }, [addParticles, addShockwave, addScreenShake, checkPaddleCollision, highScore]);

  const updateAI = useCallback(() => {
    const diff = DIFFICULTIES[gameStateRef.current.difficulty];
    const { w, h } = canvasSizeRef.current;
    const puck = puckRef.current;
    const ai = aiPaddleRef.current;

    // Store previous position for velocity tracking
    ai.prevX = ai.x;
    ai.prevY = ai.y;

    let targetX: number, targetY: number;

    if (puck.vy < 0) {
      // Puck moving toward AI - predict where it will be
      const timeToReach = Math.max((ai.y - puck.y) / (-puck.vy || 1), 0);
      const predictedX = puck.x + puck.vx * timeToReach * diff.predict;
      // Add some randomness based on difficulty
      targetX = predictedX + (Math.random() - 0.5) * diff.error;
      targetY = h * 0.15;

      // Aggressive: move forward to intercept
      if (puck.y < h * 0.4 && diff.predict > 0.5) {
        targetY = Math.min(puck.y - 20, h * 0.35);
      }
    } else {
      // Puck moving away - return to defensive position
      targetX = w / 2 + (Math.random() - 0.5) * diff.error;
      targetY = h * 0.18;
    }

    // Clamp target within AI's half
    targetX = Math.max(ai.radius, Math.min(w - ai.radius, targetX));
    targetY = Math.max(ai.radius, Math.min(h / 2 - ai.radius, targetY));

    // Move toward target with difficulty-based speed
    const moveSpeed = diff.reaction * (1 + diff.speed * 10);
    ai.x += (targetX - ai.x) * moveSpeed;
    ai.y += (targetY - ai.y) * moveSpeed;

    // Calculate AI paddle velocity (for physics transfer)
    ai.vx = ai.x - ai.prevX;
    ai.vy = ai.y - ai.prevY;
  }, []);

  const updatePlayer = useCallback(() => {
    const { w, h } = canvasSizeRef.current;
    const paddle = playerPaddleRef.current;
    const mouse = mousePosRef.current;

    // Store previous position for velocity tracking
    paddle.prevX = paddle.x;
    paddle.prevY = paddle.y;

    // Smooth follow with responsive feel
    paddle.x += (mouse.x - paddle.x) * PADDLE_SMOOTHING;
    paddle.y += (mouse.y - paddle.y) * PADDLE_SMOOTHING;

    // Constrain to player's half
    paddle.x = Math.max(paddle.radius, Math.min(w - paddle.radius, paddle.x));
    paddle.y = Math.max(h / 2 + paddle.radius, Math.min(h - paddle.radius, paddle.y));

    // Calculate player paddle velocity (for physics transfer)
    paddle.vx = paddle.x - paddle.prevX;
    paddle.vy = paddle.y - paddle.prevY;
  }, []);

  const updateParticles = useCallback(() => {
    const gs = gameStateRef.current;

    gs.particles = gs.particles.filter(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.life--;
      p.alpha = p.life / p.maxLife;
      p.vx *= 0.93;
      p.vy *= 0.93;
      return p.life > 0;
    });

    gs.trailParticles = gs.trailParticles.filter(p => {
      p.life--;
      p.alpha *= 0.9;
      return p.life > 0 && p.alpha > 0.01;
    });

    gs.shockwaves = gs.shockwaves.filter(s => {
      s.radius += (s.maxRadius - s.radius) * 0.15;
      s.alpha *= 0.88;
      return s.alpha > 0.02;
    });

    // Decay screen shake
    const shake = gs.screenShake;
    if (shake.intensity > 0.1) {
      shake.x = (Math.random() - 0.5) * shake.intensity * 2;
      shake.y = (Math.random() - 0.5) * shake.intensity * 2;
      shake.intensity *= 0.85;
    } else {
      shake.x = 0;
      shake.y = 0;
      shake.intensity = 0;
    }

    // Decay hit power display
    gs.hitPower *= 0.92;
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { w, h } = canvasSizeRef.current;
    const puck = puckRef.current;
    const player = playerPaddleRef.current;
    const ai = aiPaddleRef.current;
    const gs = gameStateRef.current;
    const goalWidth = w * GOAL_WIDTH_RATIO;
    const goalLeft = (w - goalWidth) / 2;
    const shake = gs.screenShake;

    ctx.save();
    ctx.translate(shake.x, shake.y);

    // Background
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(-5, -5, w + 10, h + 10);

    const grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, h * 0.6);
    grad.addColorStop(0, '#16213e');
    grad.addColorStop(1, '#0f0f23');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Center line
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Center circle
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.15, 0, Math.PI * 2);
    ctx.stroke();

    // Goals
    // Top goal (AI's)
    const goalGradTop = ctx.createLinearGradient(goalLeft, 0, goalLeft + goalWidth, 0);
    goalGradTop.addColorStop(0, 'rgba(255,107,107,0)');
    goalGradTop.addColorStop(0.5, 'rgba(255,107,107,0.2)');
    goalGradTop.addColorStop(1, 'rgba(255,107,107,0)');
    ctx.fillStyle = goalGradTop;
    ctx.fillRect(goalLeft, 0, goalWidth, 8);

    ctx.strokeStyle = 'rgba(255,107,107,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(goalLeft, 0);
    ctx.lineTo(goalLeft, 18);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(goalLeft + goalWidth, 0);
    ctx.lineTo(goalLeft + goalWidth, 18);
    ctx.stroke();

    // Bottom goal (Player's)
    const goalGradBot = ctx.createLinearGradient(goalLeft, h, goalLeft + goalWidth, h);
    goalGradBot.addColorStop(0, 'rgba(0,210,255,0)');
    goalGradBot.addColorStop(0.5, 'rgba(0,210,255,0.2)');
    goalGradBot.addColorStop(1, 'rgba(0,210,255,0)');
    ctx.fillStyle = goalGradBot;
    ctx.fillRect(goalLeft, h - 8, goalWidth, 8);

    ctx.strokeStyle = 'rgba(0,210,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(goalLeft, h);
    ctx.lineTo(goalLeft, h - 18);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(goalLeft + goalWidth, h);
    ctx.lineTo(goalLeft + goalWidth, h - 18);
    ctx.stroke();

    // Shockwaves
    gs.shockwaves.forEach(s => {
      ctx.globalAlpha = s.alpha;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;

    // Trail particles
    gs.trailParticles.forEach(p => {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Puck
    if (!gs.goalScored || gs.goalTimer % 10 < 7) {
      const puckSpeed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);

      // Puck glow (intensity based on speed)
      const glowIntensity = Math.min(0.4, puckSpeed * 0.04);
      const glowColor = puckSpeed > 8 ? 'rgba(255,100,50,' : puckSpeed > 5 ? 'rgba(255,200,50,' : 'rgba(255,255,255,';
      const puckGlow = ctx.createRadialGradient(puck.x, puck.y, 0, puck.x, puck.y, puck.radius * 3);
      puckGlow.addColorStop(0, glowColor + glowIntensity + ')');
      puckGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = puckGlow;
      ctx.beginPath();
      ctx.arc(puck.x, puck.y, puck.radius * 3, 0, Math.PI * 2);
      ctx.fill();

      // Puck body with spin visual
      ctx.save();
      ctx.translate(puck.x, puck.y);
      ctx.rotate(puck.spin * 10); // visual rotation from spin

      const puckGrad = ctx.createRadialGradient(
        -puck.radius * 0.3, -puck.radius * 0.3, 0,
        0, 0, puck.radius
      );
      puckGrad.addColorStop(0, '#ffffff');
      puckGrad.addColorStop(0.6, '#e8e8e8');
      puckGrad.addColorStop(1, '#999999');
      ctx.fillStyle = puckGrad;
      ctx.beginPath();
      ctx.arc(0, 0, puck.radius, 0, Math.PI * 2);
      ctx.fill();

      // Spin indicator line
      if (Math.abs(puck.spin) > 0.01) {
        ctx.strokeStyle = 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-puck.radius * 0.6, 0);
        ctx.lineTo(puck.radius * 0.6, 0);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, puck.radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }

    // Draw paddles
    const drawPaddle = (paddle: Paddle, color: string, darkColor: string) => {
      const paddleSpeed = Math.sqrt(paddle.vx * paddle.vx + paddle.vy * paddle.vy);

      // Motion blur / glow based on paddle speed
      if (paddleSpeed > 1) {
        const blurAlpha = Math.min(0.3, paddleSpeed * 0.05);
        ctx.globalAlpha = blurAlpha;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(paddle.x - paddle.vx * 2, paddle.y - paddle.vy * 2, paddle.radius * 1.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Outer glow
      const glowSize = paddle.radius * (2.5 + paddleSpeed * 0.2);
      const glow = ctx.createRadialGradient(paddle.x, paddle.y, 0, paddle.x, paddle.y, glowSize);
      glow.addColorStop(0, color + '40');
      glow.addColorStop(0.5, color + '15');
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(paddle.x, paddle.y, glowSize, 0, Math.PI * 2);
      ctx.fill();

      // Body
      const pGrad = ctx.createRadialGradient(
        paddle.x - paddle.radius * 0.3, paddle.y - paddle.radius * 0.3, 0,
        paddle.x, paddle.y, paddle.radius
      );
      pGrad.addColorStop(0, color);
      pGrad.addColorStop(1, darkColor);
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(paddle.x, paddle.y, paddle.radius, 0, Math.PI * 2);
      ctx.fill();

      // Inner ring
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(paddle.x, paddle.y, paddle.radius * 0.6, 0, Math.PI * 2);
      ctx.stroke();

      // Center dot
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath();
      ctx.arc(paddle.x, paddle.y, paddle.radius * 0.2, 0, Math.PI * 2);
      ctx.fill();

      // Border
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(paddle.x, paddle.y, paddle.radius, 0, Math.PI * 2);
      ctx.stroke();

      // Velocity direction indicator
      if (paddleSpeed > 2) {
        const dirX = paddle.vx / paddleSpeed;
        const dirY = paddle.vy / paddleSpeed;
        ctx.strokeStyle = color + '60';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(paddle.x, paddle.y);
        ctx.lineTo(paddle.x + dirX * paddle.radius * 1.5, paddle.y + dirY * paddle.radius * 1.5);
        ctx.stroke();
      }
    };

    drawPaddle(player, '#00d2ff', '#0077aa');
    drawPaddle(ai, '#ff6b6b', '#cc3333');

    // Explosion particles
    gs.particles.forEach(p => {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * (0.5 + p.alpha * 0.5), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Border glow
    const borderGrad = ctx.createLinearGradient(0, 0, w, 0);
    borderGrad.addColorStop(0, 'rgba(123, 47, 247, 0.4)');
    borderGrad.addColorStop(0.5, 'rgba(0, 210, 255, 0.2)');
    borderGrad.addColorStop(1, 'rgba(123, 47, 247, 0.4)');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);

    ctx.restore();
  }, []);

  const gameLoop = useCallback(() => {
    const gs = gameStateRef.current;

    if (!gs.paused) {
      if (gs.goalScored) {
        gs.goalTimer--;
        if (gs.goalTimer <= 0) {
          gs.goalScored = false;
          resetPuck(gs.playerScore > gs.aiScore ? -1 : 1);
        }
      }

      updatePlayer();
      updateAI();
      updatePuck();
      updateParticles();
    }

    draw();
    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [updatePlayer, updateAI, updatePuck, updateParticles, draw, resetPuck]);

  // Canvas input handlers
  const getCanvasPos = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height),
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleMouseMove = (e: MouseEvent) => {
      const pos = getCanvasPos(e.clientX, e.clientY);
      mousePosRef.current = pos;
    };

    const handleTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      const touch = e.touches[0];
      const pos = getCanvasPos(touch.clientX, touch.clientY);
      mousePosRef.current = pos;
    };

    const handleTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      const touch = e.touches[0];
      const pos = getCanvasPos(touch.clientX, touch.clientY);
      mousePosRef.current = pos;
    };

    canvas.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('mousedown', handleMouseMove);
    canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', handleTouchMove, { passive: false });

    return () => {
      canvas.removeEventListener('mousemove', handleMouseMove);
      canvas.removeEventListener('mousedown', handleMouseMove);
      canvas.removeEventListener('touchstart', handleTouchStart);
      canvas.removeEventListener('touchmove', handleTouchMove);
    };
  }, [getCanvasPos]);

  // Keyboard handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        togglePause();
      }
      if (e.code === 'KeyR') {
        restartGame();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Sync paused state
  useEffect(() => {
    gameStateRef.current.paused = paused;
  }, [paused]);

  // Sync difficulty
  useEffect(() => {
    gameStateRef.current.difficulty = difficulty;
  }, [difficulty]);

  // Initialize and start game loop
  useEffect(() => {
    setCanvasSize();
    initGame();
    animFrameRef.current = requestAnimationFrame(gameLoop);

    const handleResize = () => {
      setCanvasSize();
      initGame();
    };

    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animFrameRef.current);
      window.removeEventListener('resize', handleResize);
    };
  }, [setCanvasSize, initGame, gameLoop]);

  const togglePause = () => {
    setPaused(p => !p);
  };

  const restartGame = () => {
    const gs = gameStateRef.current;
    gs.playerScore = 0;
    gs.aiScore = 0;
    gs.paused = false;
    gs.goalScored = false;
    gs.hitPower = 0;
    const newGames = gamesPlayed + 1;
    setGamesPlayed(newGames);
    localStorage.setItem('airHockeyGamesPlayed', newGames.toString());
    setPlayerScore(0);
    setAiScore(0);
    setPaused(false);
    setLastHitPower(0);
    initGame();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f0c29] via-[#302b63] to-[#24243e] flex flex-col items-center justify-center overflow-hidden text-white select-none">
      <div className="flex flex-col items-center gap-3 p-2.5 max-w-full max-h-screen">
        {/* Header */}
        <div className="flex items-center justify-between w-full max-w-[420px] px-1.5 flex-wrap gap-2">
          <h1 className="text-xl font-bold bg-gradient-to-r from-[#00d2ff] to-[#7b2ff7] bg-clip-text text-transparent tracking-wide">
            ⚡ AIR HOCKEY
          </h1>
          <div className="flex items-center gap-5 bg-white/8 backdrop-blur-md rounded-xl px-5 py-2 border border-white/10">
            <div className="text-center">
              <div className="text-[0.65rem] uppercase tracking-wider opacity-70">CPU</div>
              <div className="text-3xl font-extrabold text-[#ff6b6b]">{aiScore}</div>
            </div>
            <div className="text-2xl opacity-30 font-light">:</div>
            <div className="text-center">
              <div className="text-[0.65rem] uppercase tracking-wider opacity-70">YOU</div>
              <div className="text-3xl font-extrabold text-[#00d2ff]">{playerScore}</div>
            </div>
          </div>
        </div>

        {/* Stats bar */}
        <div className="flex gap-4 text-xs opacity-60 items-center">
          <span>🏆 Best: <strong>{highScore}</strong></span>
          <span>🎯 Games: <strong>{gamesPlayed}</strong></span>
          {lastHitPower > 2 && (
            <span className="text-[#ffa500] font-bold animate-pulse">
              💥 Power: {Math.round(lastHitPower)}
            </span>
          )}
        </div>

        {/* Canvas */}
        <div ref={wrapperRef} className="relative rounded-2xl overflow-hidden shadow-[0_20px_60px_rgba(0,0,0,0.5),0_0_40px_rgba(123,47,247,0.15)]">
          <canvas
            ref={canvasRef}
            className="block touch-none"
          />
          {/* Goal flash */}
          {goalFlash && (
            <div
              className={`absolute inset-0 pointer-events-none z-[5] animate-[goalFlash_0.6s_ease-out_forwards] ${
                goalFlash === 'player'
                  ? 'bg-[radial-gradient(circle,rgba(0,210,255,0.4),transparent_70%)]'
                  : 'bg-[radial-gradient(circle,rgba(255,107,107,0.4),transparent_70%)]'
              }`}
            />
          )}
          {/* Pause overlay */}
          {paused && (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm z-10 cursor-pointer"
              onClick={togglePause}
            >
              <div className="text-3xl font-extrabold bg-gradient-to-r from-[#00d2ff] to-[#7b2ff7] bg-clip-text text-transparent mb-2">
                PAUSED
              </div>
              <div className="text-sm opacity-70">Press Space or tap to resume</div>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="flex gap-2 flex-wrap justify-center max-w-[420px]">
          <button
            onClick={restartGame}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#7b2ff7] to-[#00d2ff] text-white text-sm font-semibold cursor-pointer transition-all hover:opacity-90 hover:-translate-y-0.5 active:translate-y-0 border-none"
          >
            🔄 Restart
          </button>
          <button
            onClick={togglePause}
            className="px-4 py-2 rounded-lg bg-white/8 border border-white/15 backdrop-blur-md text-white text-sm font-medium cursor-pointer transition-all hover:bg-white/15 hover:-translate-y-0.5 active:translate-y-0"
          >
            {paused ? '▶ Resume' : '⏸ Pause'}
          </button>
          <div className="flex gap-1 bg-black/20 rounded-lg p-0.5">
            {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
              <button
                key={d}
                onClick={() => setDifficulty(d)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-all border-none ${
                  difficulty === d
                    ? 'bg-[rgba(123,47,247,0.4)] text-white border border-[rgba(123,47,247,0.6)]'
                    : 'bg-transparent text-white/80 hover:text-white'
                }`}
              >
                {d.charAt(0).toUpperCase() + d.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* Instructions */}
        <div className="text-[0.65rem] opacity-40 text-center mt-1">
          Move fast to power-hit! • Mouse/Touch to control • Space to pause • R to restart
        </div>
      </div>
    </div>
  );
}

export default App;
