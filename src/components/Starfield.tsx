import { useEffect, useRef } from 'react';

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  phase: number;
  speed: number;
  color: string;
  glint: boolean;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  len: number;
  width: number;
}

/**
 * 深空星场：缓慢明暗的星点、少量十字星芒，以及偶尔划过的流星。
 * 画在 fixed Canvas 上，作为全站最底层的氛围，不参与布局和交互。
 * 页面隐藏或系统开启「减少动态效果」时自动停掉动画，只保留静态星点。
 */
export function Starfield() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let reduced = motionQuery.matches;
    let running = false;
    let width = 0;
    let height = 0;
    let stars: Star[] = [];
    const meteors: Meteor[] = [];
    let frame = 0;
    let last = 0;
    let meteorIn = 3800 + Math.random() * 2600;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 大致保持画面里 170–250 颗星，密度随窗口面积变化
      const count = Math.min(340, Math.round((width * height) / 7800));
      stars = Array.from({ length: count }, () => {
        const bright = Math.random() < 0.055;
        const warm = Math.random() < 0.16;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          r: bright ? 1.05 + Math.random() * 0.95 : 0.3 + Math.random() * 0.75,
          alpha: bright ? 0.5 + Math.random() * 0.32 : 0.16 + Math.random() * 0.42,
          phase: Math.random() * Math.PI * 2,
          speed: 0.35 + Math.random() * 1.05,
          color: warm
            ? `hsl(${40 + Math.random() * 8} 58% 86%)`
            : `hsl(${206 + Math.random() * 30} 36% 91%)`,
          glint: bright,
        };
      });
      meteors.length = 0;
    };

    const spawnMeteor = () => {
      const angle = Math.PI * (0.16 + Math.random() * 0.08);
      const speed = 6.5 + Math.random() * 4.5;
      meteors.push({
        x: width * (0.12 + Math.random() * 0.72),
        y: -30 + Math.random() * height * 0.28,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 62 + Math.random() * 34,
        len: 110 + Math.random() * 80,
        width: 1.1 + Math.random() * 0.5,
      });
    };

    const render = (time: number) => {
      // 以 60fps 为基准换算步长，高刷屏上流星不会走得太快
      const delta = last === 0 ? 1 : Math.min(2.5, (time - last) / 16.667);
      last = time;
      ctx.clearRect(0, 0, width, height);

      for (const star of stars) {
        const twinkle = reduced
          ? 0.82
          : 0.55 + 0.45 * Math.sin(time * 0.001 * star.speed + star.phase);
        ctx.globalAlpha = star.alpha * twinkle;
        ctx.fillStyle = star.color;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
        ctx.fill();

        // 亮星带一点很淡的十字星芒，静止时也能认出「星」的形状
        if (star.glint) {
          const arm = star.r * 6.5;
          ctx.globalAlpha = star.alpha * twinkle * 0.3;
          ctx.strokeStyle = star.color;
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          ctx.moveTo(star.x - arm, star.y);
          ctx.lineTo(star.x + arm, star.y);
          ctx.moveTo(star.x, star.y - arm);
          ctx.lineTo(star.x, star.y + arm);
          ctx.stroke();
        }
      }

      if (!reduced) {
        meteorIn -= delta * 16.667;
        if (meteorIn <= 0) {
          if (meteors.length < 2) {
            spawnMeteor();
            meteorIn = 7000 + Math.random() * 7000;
          } else {
            meteorIn = 2200;
          }
        }

        for (let index = meteors.length - 1; index >= 0; index -= 1) {
          const meteor = meteors[index];
          meteor.x += meteor.vx * delta;
          meteor.y += meteor.vy * delta;
          meteor.life += delta;
          const progress = meteor.life / meteor.maxLife;
          const fade = Math.sin(Math.PI * Math.min(1, progress));
          const magnitude = Math.hypot(meteor.vx, meteor.vy) || 1;
          const tailX = meteor.x - (meteor.vx / magnitude) * meteor.len;
          const tailY = meteor.y - (meteor.vy / magnitude) * meteor.len;

          const trail = ctx.createLinearGradient(meteor.x, meteor.y, tailX, tailY);
          trail.addColorStop(0, `rgba(255, 243, 216, ${0.72 * fade})`);
          trail.addColorStop(0.55, `rgba(255, 236, 200, ${0.22 * fade})`);
          trail.addColorStop(1, 'rgba(255, 236, 200, 0)');
          ctx.globalAlpha = 1;
          ctx.strokeStyle = trail;
          ctx.lineWidth = meteor.width;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(meteor.x, meteor.y);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();

          ctx.globalAlpha = 0.9 * fade;
          ctx.fillStyle = '#fff6dd';
          ctx.beginPath();
          ctx.arc(meteor.x, meteor.y, 1.5, 0, Math.PI * 2);
          ctx.fill();

          if (progress >= 1) meteors.splice(index, 1);
        }
      }

      ctx.globalAlpha = 1;
    };

    const renderStill = () => {
      last = 0;
      render(performance.now());
    };

    const loop = (time: number) => {
      if (!running) return;
      render(time);
      if (running) frame = requestAnimationFrame(loop);
    };

    const stop = () => {
      running = false;
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    const start = () => {
      if (running || reduced || document.hidden) return;
      running = true;
      last = 0;
      frame = requestAnimationFrame(loop);
    };

    const onResize = () => {
      resize();
      if (reduced) renderStill();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
        return;
      }
      if (reduced) renderStill();
      else start();
    };

    const onMotionChange = (event: MediaQueryListEvent) => {
      reduced = event.matches;
      if (reduced) {
        stop();
        renderStill();
      } else {
        start();
      }
    };

    resize();
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibilityChange);
    motionQuery.addEventListener('change', onMotionChange);
    if (reduced) renderStill();
    else start();

    return () => {
      stop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      motionQuery.removeEventListener('change', onMotionChange);
    };
  }, []);

  return <canvas ref={canvasRef} className="starfield" aria-hidden="true" />;
}