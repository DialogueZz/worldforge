import { clamp, ease, field, materialColor, materialIds, mixColor } from './map-materials.js';

const islands = [
  [43,48,27,29,.26], [32,57,17,12,-.36], [52,29,14,9,.31],
  [81,29,8,12,-.24], [79,69,12,7,.36], [20,78,7,8,-.25], [65,84,4,5,.22],
];
const bays = [[58,48,14,9],[34,24,10,9],[42,76,8,9]];

function island(x,y) {
  let shore = -2;
  for (const [cx,cy,w,h,angle] of islands) {
    const dx = x-cx, dy = y-cy;
    shore = Math.max(shore,1-Math.hypot((dx+dy*angle)/w,(dy-dx*angle)/h));
  }
  for (const [cx,cy,w,h] of bays) shore = Math.min(shore,(Math.hypot((x-cx)/w,(y-cy)/h)-1)*.7);
  return shore;
}

export function makeTemplateTerrain(mode, columns, rows, ridges, vegetation) {
  const height = new Float32Array(columns*rows), colors = new Uint32Array(height.length), stone = new Uint8Array(height.length);
  const shore = materialIds.indexOf('desert'), forest = materialIds.indexOf('forest');
  const grass = materialIds.indexOf('grass'), water = materialIds.indexOf('water'), farm = materialIds.indexOf('farm');
  const rock = materialIds.indexOf('mountain'), pine = materialIds.indexOf('pine'), marsh = materialIds.indexOf('marsh');
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const i = y*columns+x;
    const u = Math.round(x*640/columns), v = Math.round(y*480/rows);
    const px = x*100/columns, py = y*100/rows;
    const detail = field(u+192,v-64,42);
    const broad = field(u-118,v+34,105);
    let ground, material = grass, secondary = grass, mix = 0;
    if (mode === 'terrain-island') {
      const coastline = island(px+(detail-.5)*5,py+(broad-.5)*7)+(broad-.5)*.21+(detail-.5)*.10+(field(u,v,13)-.5)*.071;
      const interior = ease(.12,.57,coastline);
      const spine = 1-ease(4,22,Math.abs(px-37+(py-45)*.30));
      const highland = interior*(.25+spine*.75)*(.44+broad*.56);
      ground = coastline < 0 ? Math.max(-650,coastline*610) : 9+coastline*460+(highland ? highland*ridges(u,v)*1.38 : 0);
      material = coastMaterial(coastline);
      if (coastline > .10) {
        secondary = broad > .61 ? pine : forest;
        mix = ease(.35,.73,broad)*ease(.09,.34,coastline);
      }
      if (highland > .28) {
        if (highland > .50) { material = rock; secondary = rock; }
        else { secondary = rock; mix = ease(.28,.50,highland); }
        stone[i] = 255*ease(.28,.57,highland);
      }
    } else if (mode === 'terrain-plains') {
      const course = 51+15*Math.sin(py*.072+.48)+5.2*Math.sin(py*.16-.5)+(field(70,v,72)-.5)*6;
      const channel = Math.abs(px-course);
      const lake = Math.hypot((px-29+(detail-.5)*3.8)/6.3,(py-32+(broad-.5)*6)/8.2);
      const wet = Math.min(channel-(1.45+field(20,v,47)*1.8+detail*.75), (lake-1)*6);
      ground = wet < 0 ? -48+wet*18 : 44+Math.min(wet*14,190)+broad*160+detail*32;
      material = wet < 0 ? water : grass;
      if (wet >= 0) {
        secondary = wet < 3.8 ? marsh : broad < .58 ? farm : forest;
        mix = wet < 3.8 ? (1-ease(.1,3.8,wet))*.82 :
          ease(.42,.75,detail)*ease(3.8,8,wet)*(.55+ease(.12,.36,Math.abs(broad-.5))*.45);
      }
    } else {
      const valley = 49+10*Math.sin(py*.072)-.13*(py-50)+(field(118,v,82)-.5)*5;
      const distance = Math.abs(px-valley);
      const divide = ease(2.5,17+detail*12,distance)*(.56+.44*broad);
      const river = 0.8+field(81,v,59)*.94;
      const taper = .62+.38*ease(0,19,Math.min(px,100-px,py,100-py));
      const shelf = ridges(u,v);
      ground = distance < river ? -65 : 113+detail*140+divide*taper*(shelf*2.1+710*ease(.35,.8,broad));
      material = distance < river ? water : divide > .56 ? rock : grass;
      if (distance >= river) {
        secondary = divide > .39 ? rock : pine;
        mix = divide > .39 ? ease(.39,.62,divide) : ease(.16,.40,divide)*(.45+detail*.5);
        stone[i] = 255*ease(.34,.65,divide);
      }
    }
    height[i] = ground;
    const color = materialColor(material,u,v,vegetation);
    colors[i] = mix && secondary !== material ? mixColor(color,materialColor(secondary,u,v,vegetation),clamp(mix,0,1)) : color;
  }
  return { height, colors, stone };

  function coastMaterial(coastline) {
    return coastline < 0 ? water : coastline < .063 ? shore : grass;
  }
}
