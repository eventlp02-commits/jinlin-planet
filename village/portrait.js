import * as THREE from 'three';

// Two painted expressions share an atlas. Animation changes its UV origin only.
export function portrait(puppy) {
  if (!globalThis.document?.createElement) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const oval = (x, y, rx, ry, color, angle = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    ctx.fill();
  };
  const arc = (x, y, cx, cy, ex, ey, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
  };
  for (let blink = 0; blink < 2; blink++) {
    ctx.save();
    ctx.translate(512 * blink, 0);
    const wash = ctx.createLinearGradient(0, 40, 0, 230);
    wash.addColorStop(0, puppy ? '#eaa454' : '#ffdcba');
    wash.addColorStop(.63, puppy ? '#df9b56' : '#f8c9a4');
    wash.addColorStop(1, puppy ? '#c17c43' : '#e5aa8f');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 512, 256);
    // The sphere faces +Z at U=1/4.
    ctx.translate(128, 0);
    if (puppy) {
      oval(0, 163, 62, 37, '#fdf3dc');
      oval(-33, 148, 28, 14, '#fdf3dc', .18);
      oval(31, 146, 27, 15, '#fdf3dc', -.21);
      oval(-4, 105, 6, 24, '#f1bb74', -.22);
    }
    for (const side of [-1, 1]) {
      const x = side * (puppy ? 26 : 20), y = puppy ? 116 : 132;
      if (puppy) {
        oval(x + side * 2, y - 15, 6.1, 2.9, '#ffdfa6', side * .18);
      } else {
        arc(x - 9, 116 + side, x, 110 + side, x + 9, 114 - side, '#55433b', 2.1);
        const blush = ctx.createRadialGradient(x * 1.55, 145, 0, x * 1.55, 145, 10);
        blush.addColorStop(0, 'rgba(224,128,111,.46)');
        blush.addColorStop(1, 'rgba(232,150,125,0)');
        oval(x * 1.55, 144, 11, 6, blush);
        for (let j = 0; j < 3; j++) oval(side * (25 + 3 * j), 145 + j%2 * 1.5, .68, .6, '#c68870');
      }
      if (blink) {
        arc(x - 7, y + 1, x, y - 2, x + 7, y, '#4a382f', 2);
      } else {
        if (!puppy) oval(x, y, 11, 8.6, '#fff2db', side * -.05);
        oval(x + .6, y, puppy ? 9.3 : 7.5, puppy ? 9.6 : 8.1, '#302629');
        oval(x + 1, y + 3.9, 4.5, 3, puppy ? '#916044' : '#805540');
        arc(x - 9.7, y - 1, x - 1, y - 14.3, x + 8.7, y - 2, '#443638', 1.85);
        oval(x - 2.2, y - 3.2, 2.9, 3.0, '#fffdf0');
        oval(x + 2.8, y + 2.1, 1.3, 1.3, 'rgba(255,252,235,.82)');
      }
    }
    if (!puppy) {
      oval(0,149,3.4,2.2,'#e4a283');
      arc(-2,149,0,151.8,3.3,149.4,'#ad7460',1.6);
      arc(-9, 161.5, 1, 169.2, 10.4, 159.8, '#854e41', 2.2);
    }
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.x = .5;
  return map;
}
