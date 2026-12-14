// Metres on the original village chart. These paths interpret the photographed
// village and the irrigation pattern. They are scenic reconstructions, not survey lines.
export const waterways = [
  { name: '北湖引水渠', points: [
    [-43,-89,4.9],[-35,-94,4.6],[-25,-100,4.0],[-16,-105,3.4],[-4,-108,2.9],[12,-109,2.7],[25,-106,2.8],
  ] },
  { name: '北田横渠', points: [
    [26,-92,1.7],[35,-91,1.5],[51,-90.4,1.4],[67,-91,1.45],[73,-88,1.5],[75,-80,1.3],[75,-73,1.2],
  ] },
  { name: '北田尾渠', points: [
    [25,-106,1.9],[37,-107,1.35],[52,-107,1.32],[69,-107,1.2],[72,-104,1.3],[73,-91,1.2],[73,-88,1.4],
  ] },
  { name: '祠前洗衣圳', masonry: true, points: [
    [-8,25.4,1.3],[-4.5,25.3,1.45],[1,25.8,1.3],[6.3,26.4,1.25],[12,26,1.25],[18.5,26,1.42],[22,25.3,1.6],
  ] },
  { name: '半月塘出水溪', points: [
    [18,49,2.4],[20,54,2.05],[23,58,1.8],[22.7,63,2.1],[19.5,68,2.45],[16,74,2.6],
    [14,79.5,3.1],[9,83.6,3.7],[.5,86.2,4.25],[-11,87,4.55],[-22,86.2,4.8],[-35,84.2,4.75],
    [-47,85.8,4.55],[-56,89,4.35],[-64,95,4.15],[-70,101,3.65],[-75,109,3.0],[-76,116,2.4],
  ] },
  { name: '南田支渠', points: [
    [-26,87,1.8],[-24,92,1.45],[-20,95,1.18],[-9,97,1.15],[5,97.6,1.1],[22,98.0,1.15],[34,99,1.25],[41,96,1.2],
  ] },
];
const channelSegments = waterways.map(({points}) => {
  const pieces = [];
  for (let i=1; i<points.length; i++) {
    const [x,z,r]=points[i-1], [xx,zz,rr]=points[i];
    const dx=xx-x, dz=zz-z;
    pieces.push({x,z,r,dx,dz,dr:rr-r,k:1/(dx*dx+dz*dz)});
  }
  const pad=Math.max(...points.map(p=>p[2]))+4;
  return {
    left:Math.min(...points.map(p=>p[0]))-pad, right:Math.max(...points.map(p=>p[0]))+pad,
    top:Math.min(...points.map(p=>p[1]))-pad, bottom:Math.max(...points.map(p=>p[1]))+pad, pieces,
  };
});
export function branchDistance(x,z) {
  let d=200;
  for (const c of channelSegments) {
    if(x<c.left || x>c.right || z<c.top || z>c.bottom) continue;
    for(const s of c.pieces) {
      const a=x-s.x,b=z-s.z,t=Math.max(0,Math.min(1,(a*s.dx+b*s.dz)*s.k));
      d=Math.min(d,Math.hypot(a-t*s.dx,b-t*s.dz)-(s.r+t*s.dr));
    }
  }
  return d;
}
export function canalHalfWidth(z) {
  // Keep original wharf and masonry bridge seats. Broaden at the northern inlet
  // and in the long reach between the two central bridges.
  const bell=(mid,width)=>Math.exp(-((z-mid)**2)/(width*width));
  return 2.46+1.45*bell(-85,18)+.92*bell(-12,7.5)+.54*bell(25,9);
}
