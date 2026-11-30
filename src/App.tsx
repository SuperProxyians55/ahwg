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
}

interface Paddle {
  x: number;
  y: number;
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
}

interface TrailParticle {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  life: number;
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

  // Game state refs (mutable, not triggering re-renders)
  const gameStateRef = useRef({
    paused: false,
    playerScore: 0,
    aiScore: 0,
    difficulty: 'medium' as Difficulty,
    goalScored: false,
    goalTimer: 0,
    particles: [] as Particle[],
    trailParticles: [] as TrailParticle[],
  });

  const puckRef = useRef<Puck>({ x: 0, y: 0, vx: 0, vy: 0, radius: 0, maxSpeed: 0 });
  const playerPaddleRef = useRef<Paddle>({ x: 0, y: 0, radius: 0 });
  const aiPaddleRef = useRef<Paddle>({ x: 0, y: 0, radius: 0 });
  const mousePosRef = useRef<Vec2>({ x: 0, y: 0 });
  const canvasSizeRef = useRef({ w: 0, h: 0 });

  const setCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const maxW = Math.min(400, window.innerWidth - 30);
    const maxH = Math.min(600, window.innerHeight - 240);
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
      vx: (Math.random() - 0.5) * 3,
      vy: (Math.random() > 0.5 ? 1 : -1) * 2,
      radius: pr,
      maxSpeed: w * 0.02,
    };

    playerPaddleRef.current = {
      x: w / 2,
      y: h * 0.82,
      radius: pdr,
    };

    aiPaddleRef.current = {
      x: w / 2,
      y: h * 0.18,
      radius: pdr,
    };

    mousePosRef.current = { x: w / 2, y: h * 0.82 };

    gameStateRef.current.particles = [];
    gameStateRef.current.trailParticles = [];
    gameStateRef.current.goalScored = false;
    gameStateRef.current.goalTimer = 0;
  }, []);

  const resetPuck = useCallback((direction: number) => {
    const { w, h } = canvasSizeRef.current;
    puckRef.current.x = w / 2;
    puckRef.current.y = h / 2;
    puckRef.current.vx = (Math.random() - 0.5) * 2;
    puckRef.current.vy = direction * 2;
  }, []);

  const addParticles = useCallback((x: number, y: number, color: string, count: number) => {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 3 + 1;
      gameStateRef.current.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: Math.random() * 3 + 1,
        alpha: 1,
        color,
        life: 20 + Math.random() * 10,
      });
    }
  }, []);

  const checkPaddleCollision = useCallback((paddle: Paddle, isPlayer: boolean) => {
    const puck = puckRef.current;
    const dx = puck.x - paddle.x;
    const dy = puck.y - paddle.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const minDist = puck.radius + paddle.radius;

    if (dist < minDist && dist > 0) {
      const angle = Math.atan2(dy, dx);
      puck.x = paddle.x + Math.cos(angle) * minDist;
      puck.y = paddle.y + Math.sin(angle) * minDist;

      const nx = dx / dist;
      const ny = dy / dist;

      const hitPower = 1.3;
      const currentSpeed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);
      puck.vx = nx * currentSpeed * hitPower;
      puck.vy = ny * currentSpeed * hitPower;

      const newSpeed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);
      if (newSpeed < 2) {
        puck.vx = (puck.vx / newSpeed) * 2;
        puck.vy = (puck.vy / newSpeed) * 2;
      }

      addParticles(puck.x, puck.y, isPlayer ? '#00d2ff' : '#ff6b6b', 8);
    }
  }, [addParticles]);

  const updatePuck = useCallback(() => {
    const gs = gameStateRef.current;
    if (gs.goalScored) return;

    const { w, h } = canvasSizeRef.current;
    const puck = puckRef.current;
    const goalWidth = w * GOAL_WIDTH_RATIO;
    const goalLeft = (w - goalWidth) / 2;
    const goalRight = goalLeft + goalWidth;

    // Friction
    puck.vx *= 0.998;
    puck.vy *= 0.998;

    // Speed limit
    const speed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);
    if (speed > puck.maxSpeed) {
      puck.vx = (puck.vx / speed) * puck.maxSpeed;
      puck.vy = (puck.vy / speed) * puck.maxSpeed;
    }

    puck.x += puck.vx;
    puck.y += puck.vy;

    // Wall collisions
    if (puck.x - puck.radius < 0) {
      puck.x = puck.radius;
      puck.vx = Math.abs(puck.vx) * 0.9;
      addParticles(puck.x, puck.y, '#fff', 3);
    }
    if (puck.x + puck.radius > w) {
      puck.x = w - puck.radius;
      puck.vx = -Math.abs(puck.vx) * 0.9;
      addParticles(puck.x, puck.y, '#fff', 3);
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
        return;
      } else {
        puck.y = puck.radius;
        puck.vy = Math.abs(puck.vy) * 0.9;
        addParticles(puck.x, puck.y, '#fff', 3);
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
        return;
      } else {
        puck.y = h - puck.radius;
        puck.vy = -Math.abs(puck.vy) * 0.9;
        addParticles(puck.x, puck.y, '#fff', 3);
      }
    }

    // Paddle collisions
    checkPaddleCollision(playerPaddleRef.current, true);
    checkPaddleCollision(aiPaddleRef.current, false);

    // Trail particles
    if (speed > 1.5) {
      gs.trailParticles.push({
        x: puck.x,
        y: puck.y,
        radius: puck.radius * 0.5,
        alpha: 0.4,
        life: 15,
      });
    }
  }, [addParticles, checkPaddleCollision, highScore]);

  const updateAI = useCallback(() => {
    const diff = DIFFICULTIES[gameStateRef.current.difficulty];
    const { w, h } = canvasSizeRef.current;
    const puck = puckRef.current;
    const ai = aiPaddleRef.current;

    let targetX: number, targetY: number;

    if (puck.vy < 0) {
      const timeToReach = (ai.y - puck.y) / (-puck.vy || 1);
      const predictedX = puck.x + puck.vx * timeToReach * diff.predict;
      targetX = predictedX + (Math.random() - 0.5) * diff.error;
      targetY = h * 0.15;
    } else {
      targetX = w / 2 + (Math.random() - 0.5) * diff.error;
      targetY = h * 0.18;
    }

    targetX = Math.max(ai.radius, Math.min(w - ai.radius, targetX));
    targetY = Math.max(ai.radius, Math.min(h / 2 - ai.radius, targetY));

    ai.x += (targetX - ai.x) * diff.reaction;
    ai.y += (targetY - ai.y) * diff.reaction;
  }, []);

  const updatePlayer = useCallback(() => {
    const { w, h } = canvasSizeRef.current;
    const paddle = playerPaddleRef.current;
    const mouse = mousePosRef.current;

    paddle.x += (mouse.x - paddle.x) * 0.3;
    paddle.y += (mouse.y - paddle.y) * 0.3;

    paddle.x = Math.max(paddle.radius, Math.min(w - paddle.radius, paddle.x));
    paddle.y = Math.max(h / 2 + paddle.radius, Math.min(h - paddle.radius, paddle.y));
  }, []);

  const updateParticles = useCallback(() => {
    const gs = gameStateRef.current;
    gs.particles = gs.particles.filter(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= 0.04;
      p.life--;
      p.vx *= 0.95;
      p.vy *= 0.95;
      return p.life > 0 && p.alpha > 0;
    });

    gs.trailParticles = gs.trailParticles.filter(p => {
      p.life--;
      p.alpha -= 0.03;
      return p.life > 0 && p.alpha > 0;
    });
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

    // Background
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, w, h);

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
    ctx.fillStyle = 'rgba(255,107,107,0.15)';
    ctx.fillRect(goalLeft, 0, goalWidth, 6);
    ctx.strokeStyle = 'rgba(255,107,107,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(goalLeft, 0);
    ctx.lineTo(goalLeft, 15);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(goalLeft + goalWidth, 0);
    ctx.lineTo(goalLeft + goalWidth, 15);
    ctx.stroke();

    ctx.fillStyle = 'rgba(0,210,255,0.15)';
    ctx.fillRect(goalLeft, h - 6, goalWidth, 6);
    ctx.strokeStyle = 'rgba(0,210,255,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(goalLeft, h);
    ctx.lineTo(goalLeft, h - 15);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(goalLeft + goalWidth, h);
    ctx.lineTo(goalLeft + goalWidth, h - 15);
    ctx.stroke();

    // Trail particles
    gs.trailParticles.forEach(p => {
      ctx.globalAlpha = p.alpha * 0.5;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Puck
    if (!gs.goalScored || gs.goalTimer % 10 < 7) {
      const puckGlow = ctx.createRadialGradient(puck.x, puck.y, 0, puck.x, puck.y, puck.radius * 2);
      puckGlow.addColorStop(0, 'rgba(255,255,255,0.2)');
      puckGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = puckGlow;
      ctx.beginPath();
      ctx.arc(puck.x, puck.y, puck.radius * 2, 0, Math.PI * 2);
      ctx.fill();

      const puckGrad = ctx.createRadialGradient(
        puck.x - puck.radius * 0.3, puck.y - puck.radius * 0.3, 0,
        puck.x, puck.y, puck.radius
      );
      puckGrad.addColorStop(0, '#ffffff');
      puckGrad.addColorStop(0.7, '#e0e0e0');
      puckGrad.addColorStop(1, '#aaaaaa');
      ctx.fillStyle = puckGrad;
      ctx.beginPath();
      ctx.arc(puck.x, puck.y, puck.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Draw paddles
    const drawPaddle = (paddle: Paddle, color: string, darkColor: string) => {
      const glow = ctx.createRadialGradient(paddle.x, paddle.y, 0, paddle.x, paddle.y, paddle.radius * 2.5);
      glow.addColorStop(0, color + '33');
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(paddle.x, paddle.y, paddle.radius * 2.5, 0, Math.PI * 2);
      ctx.fill();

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

      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.arc(paddle.x, paddle.y, paddle.radius * 0.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(paddle.x, paddle.y, paddle.radius, 0, Math.PI * 2);
      ctx.stroke();
    };

    drawPaddle(player, '#00d2ff', '#0099cc');
    drawPaddle(ai, '#ff6b6b', '#cc4444');

    // Particles
    gs.particles.forEach(p => {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Border glow
    ctx.strokeStyle = 'rgba(123, 47, 247, 0.3)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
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
    const newGames = gamesPlayed + 1;
    setGamesPlayed(newGames);
    localStorage.setItem('airHockeyGamesPlayed', newGames.toString());
    setPlayerScore(0);
    setAiScore(0);
    setPaused(false);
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

        {/* High score bar */}
        <div className="flex gap-4 text-xs opacity-60">
          <span>🏆 Best: <strong>{highScore}</strong></span>
          <span>🎯 Games: <strong>{gamesPlayed}</strong></span>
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
                  ? 'bg-[radial-gradient(circle,rgba(0,210,255,0.3),transparent_70%)]'
                  : 'bg-[radial-gradient(circle,rgba(255,107,107,0.3),transparent_70%)]'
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
          Mouse/Touch to move paddle • Space to pause • R to restart
        </div>
      </div>
    </div>
  );
}

export default App;
