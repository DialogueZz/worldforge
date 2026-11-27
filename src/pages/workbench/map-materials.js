export const materialIds = ['water', 'grass', 'farm', 'desert', 'cracked', 'forest', 'pine', 'jungle', 'marsh', 'tundra', 'mountain'];
const palette = [
  [74,127,145], [155,173,105], [180,162,104], [211,178,122], [179,127,91],
  [79,110,68], [52,88,76], [61,99,57], [109,132,106], [162,170,156], [151,139,121],
];

export const smooth = x => x*x*(3-2*x);
export const lerp = (a,b,t) => a+(b-a)*t;
export const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
export const ease = (from,to,value) => smooth(clamp((value-from)/(to-from),0,1));

export function grain(x,y) {
  let hash = Math.imul(x,0x4f1bbcdc) ^ Math.imul(y,0x5f356495);
  hash = Math.imul(hash ^ (hash >>> 15),0x2c1b3c6d);
  return ((hash ^ (hash >>> 12)) >>> 0) / 0x100000000;
}

export function field(x,y,scale) {
  const column = Math.floor(x/scale), row = Math.floor(y/scale);
  const fx = smooth(x/scale-column), fy = smooth(y/scale-row);
  return lerp(lerp(grain(column,row),grain(column+1,row),fx),lerp(grain(column,row+1),grain(column+1,row+1),fx),fy);
}

function cells(x,y,size) {
  const u = x/size, v = y/size, column = Math.floor(u), row = Math.floor(v);
  let nearest = Infinity, second = Infinity, seed = 0, offsetX = 0, offsetY = 0;
  for (let gy = row-1; gy <= row+1; gy++) for (let gx = column-1; gx <= column+1; gx++) {
    const dx = u-gx-.17-grain(gx,gy)*.66, dy = v-gy-.17-grain(gy,gx+324)*.66;
    const distance = dx*dx+dy*dy;
    if (distance < nearest) {
      second = nearest;
      nearest = distance;
      seed = grain(gx-317,gy+19);
      offsetX = dx;
      offsetY = dy;
    } else second = Math.min(second,distance);
  }
  return { seam:Math.sqrt(second)-Math.sqrt(nearest), distance:Math.sqrt(nearest), seed, dx:offsetX, dy:offsetY };
}

const byte = value => Math.round(clamp(value,0,255));
export function packColor(r,g,b,alpha = 255) { return (byte(alpha)<<24 | byte(b)<<16 | byte(g)<<8 | byte(r)) >>> 0; }

export function mixColor(under, over, opacity) {
  if (!opacity) return under;
  if (opacity >= .998 || !under) return ((Math.round(opacity*255)<<24) | (over&0xffffff)) >>> 0;
  const remaining = (under>>>24)/255*(1-opacity);
  const alpha = opacity+remaining;
  const weight = opacity/alpha;
  return packColor(lerp(under&255,over&255,weight),lerp(under>>>8&255,over>>>8&255,weight),
    lerp(under>>>16&255,over>>>16&255,weight),alpha*255);
}

export function materialColor(material,x,y,vegetation = true) {
  const broad = field(x+300,y-92,35)-.5;
  const local = field(x-81,y+172,9)-.5;
  const variation = grain(x,y)-.5;
  let light = broad*28+local*11+variation*6, tint = 0, warmth = 0;
  switch (materialIds[material]) {
    case 'water': {
      const wave = Math.sin((y+Math.sin(x*.09)*1.2+field(x,y,15)*5)*1.17+x*.036);
      light = broad*14+local*8+ease(.83,1,wave)*(3+field(x+11,y,22)*6);
      tint = field(x,y+76,54)*5;
      break;
    }
    case 'grass': {
      const tuft = vegetation && variation > .47 && broad > -.06;
      light += local*15+(tuft ? -14 : 0);
      warmth = broad*19;
      tint = local*9;
      break;
    }
    case 'farm': {
      const parcel = cells(x+local*4,y+broad*6,13);
      const hedgerow = 1-ease(.015,.095,parcel.seam);
      const furrows = Math.sin((x*Math.sin(parcel.seed*4)+y*Math.cos(parcel.seed*4))*2.15);
      light = broad*15+(parcel.seed-.5)*50+furrows*4-hedgerow*25+variation*3;
      tint = (parcel.seed>.52 ? 13 : -5)+hedgerow*9;
      warmth = parcel.seed>.52 ? -11 : 15;
      break;
    }
    case 'desert': {
      const bands = (x*.57+y*.82+field(x,y,28)*13+field(x-21,y+157,78)*16);
      const dunes = Math.sin(bands*.45), ripples = Math.sin(bands*2.1);
      light = broad*22+dunes*13+ripples*(4+dunes*2)+variation*4;
      warmth = -dunes*5;
      if (vegetation) light += ease(.82,1,dunes)*7;
      break;
    }
    case 'cracked': {
      const plate = cells(x+local*1.7,y+broad*3,5.7);
      const seam = 1-ease(.015,.12,plate.seam);
      light += (plate.seed-.5)*13-seam*34;
      light += (1-ease(.105,.20,plate.seam))*(1-seam)*14;
      warmth = 5+local*8;
      break;
    }
    case 'forest':
    case 'pine':
    case 'jungle': {
      const pine = material === 6, jungle = material === 7;
      light = broad*32+local*17+variation*7;
      tint = jungle ? broad*18+8 : local*10;
      if (!vegetation) break;
      const size = pine ? 5.8 : jungle ? 5.2 : 6.8;
      const crown = cells(x*(pine ? 1.12 : 1),y*(pine ? .78 : 1),size);
      const silhouette = pine ? Math.max((crown.dy+.44)*.78,.74*Math.abs(crown.dx)-crown.dy*.31+.13) :
        crown.distance+Math.sin(crown.dx*19+crown.dy*15)*.045;
      const canopy = 1-ease(.32,.58,silhouette);
      const sunlight = clamp((-crown.dx-crown.dy)*66,-32,32);
      light += -17+canopy*(21+sunlight+(crown.seed-.5)*41);
      if (jungle) light += field(x+71,y+17,3)*21-10;
      break;
    }
    case 'marsh': {
      const channel = Math.abs(field(x+y*.28,y,20)-.50);
      const pool = (1-ease(.025,.12,channel))*ease(-.3,.02,broad);
      light = broad*23+local*15-pool*10+variation*5;
      tint = -pool*6;
      warmth = -pool*17;
      if (vegetation && pool < .45 && variation > .42) light -= 20;
      break;
    }
    case 'tundra':
      light = broad*30+local*15+variation*12;
      warmth = (field(x+71,y-17,5)-.5)*12;
      tint = -local*7;
      break;
    case 'mountain': {
      const strata = field(x+y*.64,y*.75,24);
      const rubble = field(x-y*.38,y*.86,4);
      const seam = 1-ease(.012,.075,Math.abs(field(x+y*.27,y,10)-.5));
      light = broad*15+local*13+strata*18+rubble*13-seam*11+variation*7-14;
      warmth = strata*8-3;
      break;
    }
  }
  const [r,g,b] = palette[material];
  return packColor(r+light+warmth,g+light+tint,b+light-warmth-tint*.4);
}

export function paintBiomeSwatches(container) {
  for (const canvas of container.querySelectorAll('[data-material-preview]')) {
    const material = materialIds.indexOf(canvas.dataset.materialPreview);
    const ctx = canvas.getContext('2d');
    const preview = ctx.createImageData(canvas.width,canvas.height);
    const pixels = new Uint32Array(preview.data.buffer);
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      const p = materialColor(material,x+material*69,y+150);
      pixels[y*canvas.width+x] = p;
    }
    ctx.putImageData(preview,0,0);
  }
}
