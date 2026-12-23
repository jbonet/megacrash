// Bakes third-party car models into data the game loads through <img>: one PNG of packed geometry per type and shared JPG texture layers.
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptSimplifier as MS} from 'meshoptimizer';import sharp from 'sharp';import fs from 'fs';
const [,, OUT, only]=process.argv, D='../obj/glb/';
await MS.ready; const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
// l: real length in metres. f: which way the source faces. w: body width without mirrors. tris: budgets for near / middle / far.
const CARS={
 player:{id:'955e',f:'+z',l:4.86,tris:[1e9,9000,2200]},
 hatch:{id:'122a',f:'-x',l:3.85,tris:[1e9,9000,2200]},
 sedan:{id:'7fd6',f:'-x',l:4.42,tris:[1e9,9000,2200]},
 estate:{id:'aa0b',l:4.98,f:'-x',tris:[1e9,9000,2200]},
 suv:{id:'2866',l:4.4,f:'-x',tris:[1e9,9000,2200]},
 taxi:{id:'9e8f',l:5.1,f:'-x',tris:[1e9,9000,2200]},
 police:{id:'6176',l:5.05,f:'-x',tris:[1e9,9000,2200]},
 sports:{id:'97b1',l:3.95,f:'-x',tris:[1e9,9000,2200]},
 pickup:{id:'6c48',l:5.2,f:'-x',tris:[1e9,9000,2200]},
 van:{id:'09d7',l:5.0,f:'-x',tris:[1e9,9000,2200]},
 ambulance:{id:'2856',l:5.6,f:'-x',tris:[1e9,9000,2200]},
 truck:{id:'663a',l:6.4,f:'+x',tris:[1e9,9000,2200]},
 bus:{id:'14fe',l:11.8,f:'+x',cyl:1,tris:[1e9,14000,3400]},
 tanker:{id:'0bfe',l:8.7,f:'+z',cyl:1,tris:[1e9,14000,3400]},
 wagon:{id:'1ec9',l:15,f:'-z',fix:1,drop:/Stairs/,tris:[1e9,14000,3400]},
};
let bN=0;const layers=[{sig:null}]; // 0 = plain white
const sig=async t=>[...await sharp(t.getImage()).resize(16,16,{fit:'fill'}).removeAlpha().raw().toBuffer()];
async function layerOf(m){const a=m.getBaseColorTexture(),n=m.getNormalTexture(),r=m.getMetallicRoughnessTexture();if(!a&&!n&&!r)return 0;
 const s=[];for(const t of [a,n,r])s.push(t?await sig(t):null);
 for(let i=1;i<layers.length;i++){const L=layers[i];if(s.every((x,k)=>!x===!L.sig[k]&&(!x||x.reduce((e,v,j)=>e+Math.abs(v-L.sig[k][j]),0)/x.length<2.5)))return i;}
 layers.push({sig:s,a,n,r,name:m.getName(),bi:n||r?++bN:0});return layers.length-1;}
const srgb=v=>Math.round(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055));
function kindOf(part,mat,m){const p=part.toLowerCase(),q=mat.toLowerCase(),t=p.replace(q,'');
 const lens=/light|lamp/.test(q)&&!/headlights$/.test(q)||/SHVAN95_HEADLIGHTS|krmlgtbdy85_headlights|LIGHTS_GLASS/i.test(mat);
 if(m.getAlphaMode()==='BLEND'&&(lens||(/glass/.test(q)&&/headl|stopl|tail|turn|light/.test(t)))){ if(/lightbar|beacon|siren/.test(t))return 6; if(/turn|_ts_|signal/.test(t))return 5; if(/reverse/.test(t))return 7; if(/tail|stop|brake|rear/.test(t))return 4; return 3; }
 if(m.getAlphaMode()==='BLEND')return 2;
 if(/^(body|bodycolor|bodycolour|solar_body|dust_body|taxi_old_bodycolour)$/i.test(mat))return 1; return 0;}
const report=[];
for(const [type,C] of Object.entries(CARS)){ if(only&&!only.split(',').includes(type))continue;
 const doc=await io.read(D+fs.readdirSync(D).find(x=>x.startsWith(C.id))), mats=[], tri=[]; // tri: {part,mat,p[9],n[9],uv[6]}
 const nodes=[];doc.getRoot().getDefaultScene()?.traverse(n=>nodes.push(n));if(!nodes.length)doc.getRoot().listNodes().forEach(n=>nodes.push(n));
 const P=[],N=[],U=[],M=[],PART=[],IX=[];const names=[];
 for(const n of nodes){const me=n.getMesh();if(!me)continue;const name=n.getName()||me.getName();if(C.drop?.test(name))continue;const w=n.getWorldMatrix();
  const det=w[0]*(w[5]*w[10]-w[6]*w[9])-w[4]*(w[1]*w[10]-w[2]*w[9])+w[8]*(w[1]*w[6]-w[2]*w[5]);
  for(const pr of me.listPrimitives()){const m=pr.getMaterial(),pa=pr.getAttribute('POSITION'),na=pr.getAttribute('NORMAL'),ua=pr.getAttribute('TEXCOORD_0');if(!m||pr.getMode()!==4)continue;
   const nm=m.getName();if(m.getAlphaMode()==='MASK'||/marks/i.test(nm))continue;
   let mi=mats.findIndex(x=>x.m===m&&x.kind===kindOf(name,nm,m));if(mi<0){const c=m.getBaseColorFactor();mats.push({m,kind:kindOf(name,nm,m),layer:await layerOf(m),col:c.slice(0,3).map(srgb),alpha:c[3],rough:m.getRoughnessFactor(),metal:m.getMetallicFactor(),name:nm});mi=mats.length-1;}
   const base=P.length/3,e=[0,0,0],u=[0,0];names.push(name);
   for(let i=0;i<pa.getCount();i++){pa.getElement(i,e);const [x,y,z]=e;P.push(w[0]*x+w[4]*y+w[8]*z+w[12],w[1]*x+w[5]*y+w[9]*z+w[13],w[2]*x+w[6]*y+w[10]*z+w[14]);
    if(na){na.getElement(i,e);const a=w[0]*e[0]+w[4]*e[1]+w[8]*e[2],b=w[1]*e[0]+w[5]*e[1]+w[9]*e[2],c=w[2]*e[0]+w[6]*e[1]+w[10]*e[2],l=Math.hypot(a,b,c)||1;N.push(a/l,b/l,c/l);}else N.push(0,1,0);
    if(ua){ua.getElement(i,u);U.push(u[0],u[1]);}else U.push(0,0);M.push(mi);PART.push(names.length-1);}
   const ix=pr.getIndices();const cnt=ix?ix.getCount():pa.getCount();for(let i=0;i<cnt;i+=3){const t=[0,1,2].map(k=>base+(ix?ix.getScalar(i+k):i+k));IX.push(...(det<0?[t[0],t[2],t[1]]:t));}
  }}
 // orient: forward becomes -Z
 const rot={'-z':(x,z)=>[x,z],'+z':(x,z)=>[-x,-z],'-x':(x,z)=>[-z,x],'+x':(x,z)=>[z,-x]}[C.f];
 for(let i=0;i<P.length;i+=3){[P[i],P[i+2]]=rot(P[i],P[i+2]);[N[i],N[i+2]]=rot(N[i],N[i+2]);}
 const bb=(ids)=>{const a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(const i of ids)for(let k=0;k<3;k++){a[k]=Math.min(a[k],P[i*3+k]);b[k]=Math.max(b[k],P[i*3+k]);}return [a,b];};
 let [a,b]=bb(IX);const s=C.l/(b[2]-a[2]);const cx=(a[0]+b[0])/2,cz=(a[2]+b[2])/2;for(let i=0;i<P.length;i+=3){P[i]=(P[i]-cx)*s;P[i+1]=(P[i+1]-a[1])*s;P[i+2]=(P[i+2]-cz)*s;}
 [a,b]=bb(IX);
 // components (welded by position), to find the wheels
 const T=IX.length/3,key=new Map(),wid=new Int32Array(P.length/3);for(let i=0;i<wid.length;i++){const k=PART[i]+':'+[0,1,2].map(q=>Math.round(P[i*3+q]*2000)).join();if(!key.has(k))key.set(k,key.size);wid[i]=key.get(k);}
 const par=[...Array(key.size).keys()],fd=x=>{while(par[x]!==x)x=par[x]=par[par[x]];return x;};for(let t=0;t<T;t++){const q=[0,1,2].map(k=>fd(wid[IX[t*3+k]]));par[q[1]]=q[0];par[fd(q[2])]=fd(q[0]);}
 let wheels=[],isW=new Uint8Array(T);
 if(!C.fix){
  const isName=/wheel|tier|tire|rim_|rimstock/i,not=/steer|spare|arch|cover_|trim/i;const cand=[];
  if(!C.cyl){for(let t=0;t<T;t++){const nm=names[PART[IX[t*3]]];if(isName.test(nm)&&!not.test(nm)){isW[t]=1;cand.push(t);}}}
  // tyres: round, low components near the flanks give the wheel centres
  const comp=new Map();for(let t=0;t<T;t++){const c=fd(wid[IX[t*3]]);if(!comp.has(c))comp.set(c,[]);comp.get(c).push(t);}
  const H=b[1];for(const ts of comp.values()){if(!C.cyl&&!isW[ts[0]])continue;const [p,q]=bb(ts.flatMap(t=>[IX[t*3],IX[t*3+1],IX[t*3+2]]));const dy=q[1]-p[1],dz=q[2]-p[2],dx=q[0]-p[0];
   if(dy<.45||dy>1.25||Math.abs(dy-dz)>dy*.12||p[1]>.12||dx>1.1)continue;const cxx=(p[0]+q[0])/2;if(Math.abs(cxx)<.3)continue;wheels.push({x:cxx,y:(p[1]+q[1])/2,z:(p[2]+q[2])/2,r:dy/2,x0:p[0],x1:q[0]});}
  const m=[];for(const w of wheels){const o=m.find(o=>Math.sign(o.x)===Math.sign(w.x)&&Math.abs(o.z-w.z)<.3);if(o){o.r=Math.max(o.r,w.r);o.x0=Math.min(o.x0,w.x0);o.x1=Math.max(o.x1,w.x1);}else m.push(w);}wheels=m;
  if(C.cyl)for(let t=0;t<T;t++){const c=[0,1,2].map(k=>IX[t*3+k]);for(const w of wheels)if(c.every(i=>Math.hypot(P[i*3+1]-w.y,P[i*3+2]-w.z)<w.r*1.02&&P[i*3]>w.x0-.03&&P[i*3]<w.x1+.03)){isW[t]=1;break;}}
 }
 // one wheel mesh, taken from the rear right (front ones may be steered); outer face towards +X
 let wheelTris=[],wh=null;if(wheels.length){const R=wheels.filter(w=>w.x>0);wh=C.cyl&&type==='bus'?R.reduce((p,q)=>p.z<q.z?p:q):R.reduce((p,q)=>p.z>q.z?p:q);
  for(let t=0;t<T;t++)if(isW[t]){const i=IX[t*3];if(P[i*3]>0&&Math.abs(P[i*3+2]-wh.z)<wh.r*1.1)wheelTris.push(IX[t*3],IX[t*3+1],IX[t*3+2]);}}
 const bodyT=[];for(let t=0;t<T;t++)if(!isW[t])bodyT.push(IX[t*3],IX[t*3+1],IX[t*3+2]);
 const [ba,bbx]=bb(bodyT);const h=Math.max(bbx[1],0);
 // widths: measure at mid-height behind the mirrors
 const xs=bodyT.map(i=>[Math.abs(P[i*3]),P[i*3+1],P[i*3+2]]).filter(v=>v[2]>C.l*.05&&v[2]<C.l*.4).map(v=>v[0]);const wd=2*Math.max(...xs);
 const inner=/interior|seat|dash|steer|gear|doorcard|engine|suspension|exhaust|inner|rearview|cargobox_inner|column|void|spare|brakes/i,innerMat=/seat|interior|wood/i;
 function pack(list,o){ // -> indexed mesh; o.cy,o.cz origin; simplify; tessellate
  const map=new Map(),V=[],ix=[];for(const i of list){if(!map.has(i)){map.set(i,V.length);V.push(i);}ix.push(map.get(i));}
  // weld identical vertices
  const wk=new Map(),rem=[],V2=[];V.forEach((i,j)=>{const k=[P[i*3],P[i*3+1],P[i*3+2]].map(v=>Math.round(v*4000)).join()+'|'+[N[i*3],N[i*3+1],N[i*3+2]].map(v=>Math.round(v*30)).join()+'|'+U[i*2].toFixed(4)+U[i*2+1].toFixed(4)+M[i];if(!wk.has(k)){wk.set(k,V2.length);V2.push(i);}rem[j]=wk.get(k);});
  let I=new Uint32Array(ix.map(i=>rem[i]));I=I.filter((_,k)=>{const t=k-k%3;return I[t]!==I[t+1]&&I[t+1]!==I[t+2]&&I[t]!==I[t+2];});
  const pos=new Float32Array(V2.flatMap(i=>[P[i*3],P[i*3+1],P[i*3+2]])),att=new Float32Array(V2.flatMap(i=>[N[i*3],N[i*3+1],N[i*3+2],U[i*2],U[i*2+1]]));
  if(I.length/3>o.tris){const n=o.tris*3;const t1=MS.simplifyWithAttributes(I,pos,3,att,5,[.25,.25,.25,.2,.2],null,n,1,[])[0];let J=t1;
   if(J.length>n*1.3||J.length<n*.4){const t2=MS.simplify(I,pos,3,n,1,['Permissive'].filter(()=>MS.useExperimentalFeatures))[0];if(Math.abs(t2.length-n)<Math.abs(J.length-n))J=t2;}
   if(J.length>n*1.6||J.length<n*.3){const t3=MS.simplifySloppy(I,pos,3,null,n,1)[0];if(t3.length>n*.3)J=t3;}I=J;}
  let v=[];const remap=new Map();const idx=[];for(const i of I){if(!remap.has(i)){remap.set(i,v.length);const g=V2[i];v.push([P[g*3],P[g*3+1],P[g*3+2],N[g*3],N[g*3+1],N[g*3+2],U[g*2],U[g*2+1],M[g]]);}idx.push(remap.get(i));}
  // split long edges, always at the midpoint, so neighbouring triangles stay sealed
  let F=idx;if(o.edge)for(let pass=0;pass<5;pass++){const mid=new Map(),out=[];let any=0;const lim2=o.edge**2;
   const g=(i,j)=>{const k=i<j?i+','+j:j+','+i;if(mid.has(k))return mid.get(k);const A=v[i],B=v[j],d=(A[0]-B[0])**2+(A[1]-B[1])**2+(A[2]-B[2])**2;let r=-1;if(d>lim2){const c=A.map((x,q)=>(x+B[q])/2);const l=Math.hypot(c[3],c[4],c[5])||1;c[3]/=l;c[4]/=l;c[5]/=l;c[8]=A[8];r=v.length;v.push(c);any=1;}mid.set(k,r);return r;};
   for(let t=0;t<F.length;t+=3){const [A,B,Cc]=[F[t],F[t+1],F[t+2]],x=g(A,B),y=g(B,Cc),z=g(Cc,A),n=(x>=0)+(y>=0)+(z>=0);
    if(!n)out.push(A,B,Cc);else if(n===3)out.push(A,x,z,x,B,y,z,y,Cc,x,y,z);
    else{const c=[A,B,Cc],e=[x,y,z];if(n===1){const k=e.findIndex(q=>q>=0),p=c[k],q=c[(k+1)%3],r=c[(k+2)%3];out.push(p,e[k],r,e[k],q,r);}
     else{const k=e.findIndex(q=>q<0),p=c[k],q=c[(k+1)%3],r=c[(k+2)%3],m1=e[(k+1)%3],m2=e[(k+2)%3];out.push(m1,r,m2,p,q,m1,p,m1,m2);}}}
   F=out;if(!any)break;}
  // glass last, so it can be its own draw group
  const isG=t=>[2].includes(mats[v[F[t]][8]].kind),op=[],gl=[];for(let t=0;t<F.length;t+=3)(isG(t)?gl:op).push(F[t],F[t+1],F[t+2]);
  return {v,idx:[...op,...gl],solid:op.length};
 }
 const nameOf=i=>names[PART[i]];const outerOnly=[];for(let t=0;t<bodyT.length;t+=3){const i=bodyT[t];if(!inner.test(nameOf(i))&&!innerMat.test(mats[M[i]].name))outerOnly.push(bodyT[t],bodyT[t+1],bodyT[t+2]);}
 const big=C.l>8;
 const lods=[pack(bodyT,{tris:C.tris[0],edge:big?.45:.21}),pack(outerOnly,{tris:C.tris[1],edge:big?.7:.4}),pack(outerOnly,{tris:C.tris[2]})];
 if(wh)lods.push(pack(wheelTris,{tris:1200}),pack(wheelTris,{tris:260}));
 // binary: per lod planar + delta coded
 const bytes=[],info=[];const put16=(arr)=>{let p=0;const lo=[],hi=[];for(const x of arr){let d=(x-p)&65535;p=x;d=d&32768?((~d<<1)|1)&65535:(d<<1)&65535;lo.push(d&255);hi.push(d>>8);}bytes.push(...[]);for(const q of lo)bytes.push(q);for(const q of hi)bytes.push(q);};
 const put8=(arr)=>{let p=0;for(const x of arr){bytes.push((x-p)&255);p=x;}};
 const all=lods.flatMap(L=>L.v),ur=Math.max(1,...all.map(v=>Math.max(Math.abs(v[6]),Math.abs(v[7]))));
 lods.forEach((L,k)=>{const W=k>2,o=W?[0,wh.y,wh.z]:[0,h/2,0],sc=W?wh.r*2:C.l/2*1.05;let wx=0;if(W){const x=L.v.map(v=>v[0]);wx=(Math.min(...x)+Math.max(...x))/2;}o[0]=wx;
  // renumber vertices in index order for better deltas
  const seen=new Map(),ord=[];const ix=L.idx.map(i=>{if(!seen.has(i)){seen.set(i,ord.length);ord.push(i);}return seen.get(i);});const v=ord.map(i=>L.v[i]);if(v.length>65535)throw Error('too many vertices '+type);
  for(let q=0;q<3;q++)put16(v.map(p=>Math.round((p[q]-o[q])/sc*32767)&65535));for(let q=3;q<6;q++)put8(v.map(p=>Math.round(p[q]*127)&255));for(let q=6;q<8;q++)put16(v.map(p=>Math.round(p[q]/ur*32767)&65535));put8(v.map(p=>p[8]));put16(ix);
  info.push([v.length,ix.length,L.solid,+sc.toFixed(5)]);});
 const meta={lods:info,uv:+ur.toFixed(4),w:+wd.toFixed(3),h:+h.toFixed(3),l:C.l,r:wh?+wh.r.toFixed(3):0,wheelW:wh?+(wh.x1-wh.x0).toFixed(3):0,spots:wheels.map(w=>[+((w.x0+w.x1)/2).toFixed(3),+w.z.toFixed(3),+w.y.toFixed(3)]).sort((p,q)=>p[1]-q[1]),mats:mats.map(m=>[m.layer,layers[m.layer].bi||0,m.kind,...m.col,Math.round(m.rough*255),Math.round(m.metal*255),Math.round(m.alpha*255)])};
 const n=bytes.length,wdt=1024,hh=Math.ceil(n/3/wdt),buf=Buffer.alloc(wdt*hh*3);buf.set(bytes);await sharp(buf,{raw:{width:wdt,height:hh,channels:3}}).png({compressionLevel:9}).toFile(`${OUT}/${type}.png`);
 report.push([type,meta]);console.log(type,'w',meta.w,'h',meta.h,'r',meta.r,'spots',JSON.stringify(meta.spots),'src',T,'lods',info.map(i=>i[0]+'v/'+i[1]/3).join(' '),(fs.statSync(`${OUT}/${type}.png`).size/1024|0)+'KB');
 console.log('   ',mats.map(m=>`${m.name}:${m.kind}:${m.layer}`).join(' '));
}
// texture layers
for(let i=1;i<layers.length;i++){const L=layers[i],id=String(i).padStart(2,'0');
 if(L.a)await sharp(L.a.getImage()).resize(1024,1024,{fit:'fill'}).flatten({background:'#000'}).jpeg({quality:82,chromaSubsampling:'4:4:4'}).toFile(`${OUT}/a${id}.jpg`);
 if(L.n||L.r){const g=async t=>t?await sharp(t.getImage()).resize(1024,1024,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer():null;const n=await g(L.n),r=await g(L.r),o=Buffer.alloc(1024*1024*3);for(let k=0;k<1024*1024;k++){o[k*3]=n?n[k*3]:128;o[k*3+1]=n?n[k*3+1]:128;const ro=r?r[k*3+1]/255:1,me=r?r[k*3+2]/255:1;o[k*3+2]=Math.round((me>.5?.55+ro*.45:ro*.45)*255);}
  await sharp(o,{raw:{width:1024,height:1024,channels:3}}).jpeg({quality:88,chromaSubsampling:'4:4:4'}).toFile(`${OUT}/b${String(L.bi).padStart(2,'0')}.jpg`);}
 console.log(id,L.name,!!L.a,!!L.n,!!L.r);}
const have=layers.map((L,i)=>i&&L.a?1:0);
fs.writeFileSync(`${OUT}/cars.json`,JSON.stringify({have,detail:bN,cars:Object.fromEntries(report)}));
