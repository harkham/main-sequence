import {
  AdditiveBlending,
  BufferGeometry,
  Camera,
  type Data3DTexture,
  GLSL3,
  Mesh,
  PlaneGeometry,
  Points,
  RawShaderMaterial,
  Scene,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import type { DuelFrame } from '../core/duel.ts';

const vertex = /* glsl */ `
in vec3 position;
void main(){gl_Position=vec4(position.xy,0.,1.);}`;

const base = /* glsl */ `precision highp float;
precision highp sampler3D;
uniform sampler3D noiseMap;
uniform vec2 size;
uniform float time;
const float TAU=6.28318530718;
const float PI=3.14159265359;
const float F=4.8;
vec3 tex(vec3 p){return textureLod(noiseMap,p*.125,0.).rgb;}
float fractal(vec3 p){return .79*tex(p).b+.21*tex(p*4.07+3.12).b;}
float high(vec3 p){return .75*fractal(p)+.25*fractal(p*2.9+2.7);}
float ridge(float f){return 1.-abs(2.*f-1.);}
float sat(float v){return clamp(v,0.,1.);}
float square(float v){return v*v;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float rnd(vec2 x){return fract(52.9829189*fract(dot(x,vec2(.06711056,.00583715))));}
vec3 hash(vec2 p){
 vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.xxy+q.yzz)*q.zyx);
}
`;

const sky = /* glsl */ `out vec4 outColor;
vec3 stars(vec2 p,float scale,float density,float gain){
 vec2 uv=p*scale;
 vec3 h=hash(floor(uv));
 if(h.z>density)return vec3(0);
 vec2 d=(fract(uv)-.1-.8*h.xy)*size.y/scale;
 float r=dot(d,d);
 float m=h.z/density;
 float s=.2+.8*pow(m,9.);
 float k=exp(-r/(.16+.5*s))+.08*s*exp(-r/(2.+s*5.));
 return mix(vec3(.68,.79,1.),vec3(1.,.79,.65),h.x)*k*gain*(.35+s);
}
void main(){
 vec2 uv=(gl_FragCoord.xy-.5*size)/size.y;
 vec3 p=vec3(uv*vec2(2.4,2.4),.347);
 float a=high(p+8.81),b=high(1.38*p+4.),c=high(3.4*p+3.14);
 vec3 q=p+vec3(a,b,c)*.69;
 float dust=high(2.72*q);
 float whisp=high(10.*q+vec3(dust*2.6,a,b));
 float wispy=fractal(29.*q+3.1*whisp);
 float milky=uv.y+.42*uv.x+.39*(a-.5)+.22*(c-.5)+.12*(whisp-.5)+.032;
 float band=exp(-square(milky*5.2));
 float dark=.93*exp(-square(milky*15.+4.*(dust-.5)+4.*(wispy-.5)));
 float nebula=band*pow(max(0.,dust*.73+whisp*.87+wispy*.43-.39),2.6);
 vec3 color=mix(vec3(.06,.135,.255),vec3(.207,.08,.157),smoothstep(.2,.8,b+.26*uv.x));
 vec3 base=vec3(.008,.013,.036)+.18*color*high(p*3.);
 base+=color*(nebula*(1.-dark)+.18*band);
 base+=vec3(.13,.135,.24)*max(0.,a-.4)*.33;
 base+=stars(uv,320.,.1,.38)*(.3+.9*band)+stars(uv,104.,.135,1.24)+stars(uv,38.,.16,1.84);
 base+=stars(uv,12.,.11,4.2);base+=vec3(rnd(gl_FragCoord.xy)-.5)*.021;
 outColor=vec4(base,1.);
}`;

const uniforms = /* glsl */ `uniform float phase,roll,shift,tilt,orbit,zoom,after,flash,win;
uniform vec2 pulse;
uniform vec4 star[2];
const vec3 blues=vec3(.13,.48,1.);
const vec3 gold=vec3(1.,.255,.033);
const vec3 ice=vec3(.58,.88,1.);
const vec3 fire=vec3(1.,.72,.28);
vec3 tint(float id){return mix(blues,gold,id);}
vec3 hot(float id){return mix(ice,fire,id);}
vec3 project(vec3 p){
 float s=F/(F-p.z);
 return vec3(s*p.xy,s);
}
vec3 orbitPos(float angle,float r,float y){
 float h=sqrt(1.-tilt*tilt);
 return vec3(rot(roll)*vec2(r*cos(angle),r*sin(angle)*tilt+y*h),r*sin(angle)*h-y*tilt);
}
float spiral(float x){return 1.+x*(.065+.055*x);}`;

const stars = /* glsl */ `uniform sampler2D milky;
out vec4 outColor;
vec3 photosphere(vec3 norm,vec3 ray,float id,float energy,float surfaceScale){
 float mu=max(0.,dot(norm,-ray));
 vec3 ball=norm;
 ball.xy=rot(.36-.77*id)*ball.xy;
 ball.xz=rot(time*(.17+.035*id)+id*2.)*ball.xz;
 vec3 p=ball*3.05+id*4.86;
 float t=time*.129;
 vec3 w=vec3(fractal(p*.64+t*.28),fractal(p*.62-t*.32+4.5),fractal(p*.68+1.317+t*.32))-.5;
 vec3 q=p+1.58*w;
 vec3 u=q*1.36+vec3(3.2,t*.39,1.);
 vec3 a=tex(u),b=tex(u*2.7+1.24*vec3(a.b,a.g,a.r)+vec3(0.,.9,-t*.65));
 float loops=pow(sat(ridge(fractal(q*2.75+b.b*.47+.18*t))),7.);
 vec3 small=tex((p+1.12*w)*14.4+vec3(b.g,a.g,b.b)*1.24-t*.67);
 float sunspots=smoothstep(.57,.74,fractal(p*.7+2.35+t*.29));
 float heat=.32*a.g+.24*a.b+.26*b.g+.24*b.b+.15*loops-.20*sunspots;
 heat+=mix(.06,.32,smoothstep(.18,.72,mu)*smoothstep(20.,95.,surfaceScale))*(small.g-.41);
 heat+=.10*(small.b-.5);
 heat=clamp(heat+.049*energy,.0,1.3);
 vec3 cold=mix(vec3(.003,.026,.26),vec3(.54,.014,.003),id);
 vec3 mid=mix(vec3(.056,.43,1.63),vec3(1.48,.23,.012),id);
 vec3 warm=mix(vec3(.97,1.76,2.8),vec3(2.72,1.49,.28),id);
 vec3 col=mix(cold,mid,smoothstep(.14,.46,heat));
 col=mix(col,warm,smoothstep(.39,.75,heat));
 col+=vec3(1.75,1.58,1.23)*smoothstep(.64,.91,heat);
 float limb=.24+.84*pow(mu,1.08);
 col*=limb*(.82+heat*.39);
 col+=.78*hot(id)*(1.-smoothstep(.0,.21,mu));
 return col;
}
vec3 corona(vec2 uv,float id,float energy){
 float r=length(uv),h=max(0.,r-1.);
 vec3 color=tint(id),light=hot(id);
 vec3 glow=color*.084/(1.+4.*h*h);
 if(h>2.42)return glow;
 vec2 dir=uv/max(r,.0001);
 float t=time*.18,seed=5.56*id;
 vec3 v=vec3(dir*2.8,h*.66-t*.58+seed);
 float flare=fractal(v+3.1);
 float m=fractal(v*2.33+flare);
 float open=smoothstep(.27,.75,flare*.66+.5*m);
 float curl=fractal(vec3(uv*3.1,seed+t*.67));
 float thin=fractal(vec3(dir*24.+3.*curl+1.3*m,seed+h*3.3-t*1.25));
 float wind=pow(max(0.,thin*1.83),2.6);
 float ray=(.16+.84*open)*(.18+.58*wind)*exp(-h*(2.92-min(energy,1.5)*.6))*(.45+.84*energy);
 float arc=pow(ridge(fractal(vec3(uv*3.74,seed+t*.56)+curl*1.2)),9.)*open;
 float chromo=tex(vec3(dir*69.+4.*curl,seed+h*9.-t*1.63)).b;
 float jets=smoothstep(.3,.76,chromo)*exp(-h*(18.-9.*open));
 vec3 col=color*(ray+.42*exp(-h*4.9));
 col+=mix(color,light,.54)*(2.2*arc*exp(-h*7.4)+jets*(.8+energy)+.6*exp(-h*26.));
 float streak=exp(-abs(uv.y)*55.)*.22+exp(-abs(uv.y)*13.)*.055;
 return glow+(col+color*streak*exp(-h*.91))*(1.-smoothstep(1.84,2.42,h));
}
// Intersect the eye ray with the sphere, even at grazing angles.
void body(inout vec3 c,vec2 p,vec3 ray,int index,float px){
 vec4 body=star[index];
 vec3 center=project(body.xyz);
 vec2 uv=(p-center.xy)/max(.001,body.w*center.z);
 float d=length(uv);
 if(d>7.5||body.w<.001)return;
 float id=float(index),e=pulse[index];
 float r=body.w;
 vec3 eye=vec3(0.,0.,F)-body.xyz;
 float b=dot(eye,ray);
 vec3 closest=eye-b*ray;
 float u=dot(closest,closest)/(r*r);
 float scale=center.z*r/px;
 if(u>1.-1.5/scale){
    c+=corona(uv/max(.0001,d)*sqrt(u),id,e);
 }
 if(u<1.+1.5/scale){
   vec3 norm=normalize(closest/r-ray*sqrt(max(.0,1.-u)));
   vec3 surface=photosphere(norm,ray,id,e,scale);
   c=mix(c,surface,1.-smoothstep(1.-1.46/scale,1.+1.46/scale,u));
 }
}
`;

const streams = /* glsl */ `// Unproject the orbital plane and wind the two wakes backwards from their stars.
vec3 gas(vec2 planar,float id){
 float r=length(planar);
 float lag=mod(phase+(1.-id)*PI-atan(planar.y,planar.x)+.33,TAU)-.33;
 if(lag>4.5)return vec3(0);
 float age=max(lag,0.);
 float dr=r-orbit*(1.+shift*(id*2.-1.))*spiral(age);
 float width=(.093+.06*age)*(.84+.21*orbit);
 float off=dr/width;
 if(abs(off)>4.)return vec3(0);
 float a=time*.3+id*3.85;
 vec3 q=vec3(off*1.2,lag*2.65-a,.35*a);
 float w=fractal(q*.6-.4);
 float k=fractal(q*1.36+vec3(1.8*w,0.,1.4*w));
 float f=fractal(vec3(off*4.+3.7*w,lag*4.4-1.6*a,2.3*k+.5*a));
 float filament=fractal(vec3(off*11.+7.*w+2.1*f+2.6*k,lag*6.-1.65*a,.8*a));
 float bend=off+2.*(w-.5)+.57*(k-.5);
 float vanish=smoothstep(-.33,.06,lag)*(1.-smoothstep(2.1,4.45,lag))*exp(-.39*age);
 float strand=pow(ridge(filament),5.);
 float core=exp(-2.2*bend*bend);
 float body=exp(-.58*bend*bend)*(.16+.75*strand+1.38*core);
 float turbulent=pow(max(.0,k*.73+f*.79-.12),2.9);
 vec3 col=mix(tint(id),hot(id),.15+.56*strand);
 return (col*body*turbulent*1.23+tint(id)*exp(-.19*bend*bend)*.083)*vanish;
}
vec3 flashWave(vec2 p,float t){
 if(t<=0.)return vec3(0.);
 float d=length(p);
 vec2 dir=p/max(.0001,d);
 float shell=.25+1.63*pow(t,.82);
 vec3 q=vec3(dir*4.4,1.4*t);
 float cirrus=fractal(q);
 float finger=fractal(q*6.+cirrus*2.);
 float z=(d-shell*(.95+.13*cirrus))/.1;
 vec3 warm=hot(win);
 float fade=1.-smoothstep(.12,1.9,t);
 vec3 burst=warm*exp(-square(z*1.78))*(.34+2.73*finger*finger);
 burst+=tint(win)*exp(-square(z*.39))*(.19+cirrus);
 burst+=warm*.9*pow(finger,3.)*smoothstep(.14,1.,d/shell)*(1.-smoothstep(-2.,0.,z));
 return .65*burst*fade*smoothstep(.0,.2,t);
}
// The last close pass draws out a bridge of plasma.
vec3 strand(vec2 p){
 vec2 a=project(star[0].xyz).xy,b=project(star[1].xyz).xy;
 vec2 v=b-a;
 float x=dot(p-a,v)/max(dot(v,v),.001);
 if(x<0.||x>1.)return vec3(0);
 float y=dot(p-a,normalize(vec2(-v.y,v.x)));
 if(abs(y)>.32)return vec3(0);
 float m=time*.77;
 float bend=sin(x*TAU)*.066+sin(m*2.7+6.*x)*.016;
 float turbulent=fractal(vec3(2.*x-m,6.*y,.5*m));
 float off=(y+bend+.079*(turbulent-.5))/(.072+.54*square(x-.5));
 float smoke=fractal(vec3(x*4.4-m,off*2.,1.24*m)+turbulent*1.6);
 float thread=fractal(vec3(x*6.-m,off*9.,2.*m)+smoke*2.);
 vec3 color=mix(blues,gold,smoothstep(.15,.83,x));
 color+=vec3(.54,.44,.49)*exp(-square((x-.5)*8.));
 return color*exp(-off*off*1.8)*pow(smoke*1.97,2.)*(.13+.92*pow(ridge(thread),5.));
}
void main(){
 float px=1./zoom;
 vec2 p=(gl_FragCoord.xy-.5*size)*px;
 vec2 bg=(gl_FragCoord.xy/size-.5)*vec2(.88,.9);
 bg=rot(.018*sin(time*.18))*bg+vec2(.5)+vec2(.025*sin(.073*time),.018*cos(.115*time));
 vec3 sky=texture(milky,bg).rgb;
 vec3 c=sky*sky;
 vec2 inclined=rot(-roll)*p;
 inclined.y/=tilt;
 vec2 plane=inclined/max(.18,1.+inclined.y*sqrt(1.-tilt*tilt)/F);
 c+=(gas(plane,0.)+gas(plane,1.))*(1.-smoothstep(.0,1.3,after));
 float bridge=smoothstep(-6.,-.65,after)*(1.-smoothstep(.0,.4,after));
 if(bridge>.0)c+=strand(p)*bridge;
 c+=flashWave(p,after);
 vec3 ray=normalize(vec3(p,-F));
 if(star[0].z>star[1].z){
   body(c,p,ray,1,px);body(c,p,ray,0,px);
 }else{
   body(c,p,ray,0,px);body(c,p,ray,1,px);
 }
 c+=flash*mix(vec3(1.,.92,.84),hot(win),.3)*(.018+1.23*exp(-7.9*dot(p,p))+.28*exp(-32.*abs(p.y)))*exp(-4.3*max(0.,after));
 vec2 corners=(gl_FragCoord.xy/size-.5)*2.;
 c*=1.-.39*smoothstep(.55,1.55,length(corners));
 vec3 finish=sqrt(max(vec3(.0),1.-exp(-c*1.19)));
 finish+=vec3(rnd(gl_FragCoord.xy)-.5)/255.;
 outColor=vec4(finish,1.);
}`;

const sparks = /* glsl */ `uniform float ratio;
out vec4 col;
void main(){
 float f=float(gl_VertexID);
 vec3 h=hash(vec2(f,31.9)),k=hash(vec2(f,9.7));
 vec3 world=vec3(0);
 float id=mod(f,2.);
 float strength=0.,scale=1.;
 if(f<13500.){
    float age=fract(h.x+time*(.062+.054*k.y));
    float l=age*3.84;
    float s=sin(l*4.+time*.5+id*3.);
    float spread=(h.y+k.z-1.)*(.25+.35*age);
    world=orbitPos(phase+(1.-id)*PI-l,orbit*(1.+shift*(id*2.-1.))*spiral(l)+spread+.028*s,.14*(k.x-.5)+.043*sin(7.*l+8.*h.y));
    strength=(1.-age)*(.08+.63*pow(h.z,3.))*(1.-smoothstep(0.,1.4,after));
    scale=.75+1.4*k.z;
 }else if(f<16600.){
    float e=pulse[int(id)];
    float u=fract(h.x+time*(.27+.12*k.y));
    float distance=star[int(id)].w*(1.+(1.-u)*(1.-u)*(1.8+3.*e));
    float angle=h.y*TAU+u*1.6;
    world=star[int(id)].xyz+vec3(cos(angle),sin(angle),k.z-.5)*distance;
    strength=u*(.12+e)*(.18+.59*k.x)*smoothstep(.0,.32,u)*(1.-smoothstep(.0,.32,after));
    scale=.72+1.56*h.z;
 }else{
    float angle=h.x*TAU;
    float speed=.43+1.67*k.y;
    float z=(k.z-.5)*1.6;
    world=normalize(vec3(cos(angle),sin(angle),z))*(.21+speed*max(after,0.));
    strength=.59*smoothstep(.0,.24,after)*(1.-smoothstep(.36,2.1,after))*(.25+.92*h.z);
    scale=.8+1.9*k.x;
 }
 vec3 p=project(world);
 for(int i=0;i<2;++i){
   vec3 b=project(star[i].xyz);
   if(world.z<star[i].z+star[i].w*.52&&length(p.xy-b.xy)<b.z*star[i].w) strength=0.;
 }
 gl_Position=vec4(p.xy*zoom*2./size,0.,1.);
 gl_PointSize=clamp(scale*ratio*p.z,1.,7.);
 col=vec4(mix(tint(id),hot(id),.66),strength);
}`;

const flake = /* glsl */ `precision highp float;
in vec4 col;
out vec4 fragColor;
void main(){
 vec2 xy=gl_PointCoord*2.-1.;
 float d=dot(xy,xy);
 fragColor=vec4(col.rgb*col.a*max(.0,1.-d)*exp(-1.6*d),1.);
}`;

/** A direct pass on the existing renderer. The gas, disc and corona are
 * tone mapped together in the fragment shader, before adding the sparks. */
export class DuelRenderer {
  readonly #sky = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  readonly #camera = new Camera();
  readonly #scene = new Scene();
  readonly #quad = new PlaneGeometry(2, 2);
  readonly #particles = new BufferGeometry();
  readonly #backdrop: Mesh<PlaneGeometry, RawShaderMaterial>;
  readonly #pair: Mesh<PlaneGeometry, RawShaderMaterial>;
  readonly #dust: Points<BufferGeometry, RawShaderMaterial>;
  readonly #size = new Vector2();

  constructor(noise: Data3DTexture) {
    const uniformsForDuel = {
      noiseMap: { value: noise },
      size: { value: this.#size },
      milky: { value: this.#sky.texture },
      star: { value: new Float32Array(8) },
      pulse: { value: [0, 0] },
      ratio: { value: 1 },
      ...Object.fromEntries(
        ['phase', 'roll', 'shift', 'tilt', 'orbit', 'zoom', 'after', 'flash', 'time', 'win'].map(
          (name) => [name, { value: 0 }],
        ),
      ),
    };
    const screen = {
      glslVersion: GLSL3,
      depthWrite: false,
      depthTest: false,
      uniforms: uniformsForDuel,
    } as const;
    this.#backdrop = new Mesh(
      this.#quad,
      new RawShaderMaterial({ ...screen, vertexShader: vertex, fragmentShader: base + sky }),
    );
    this.#pair = new Mesh(
      this.#quad,
      new RawShaderMaterial({
        ...screen,
        vertexShader: vertex,
        fragmentShader: base + uniforms + stars + streams,
      }),
    );
    this.#dust = new Points(
      this.#particles,
      new RawShaderMaterial({
        ...screen,
        vertexShader: base + uniforms + sparks,
        fragmentShader: flake,
        transparent: true,
        blending: AdditiveBlending,
      }),
    );
    this.#backdrop.frustumCulled = this.#pair.frustumCulled = this.#dust.frustumCulled = false;
    this.#scene.add(this.#pair, this.#dust);
  }

  draw(renderer: WebGLRenderer, frame: DuelFrame) {
    const { x: w, y: h } = renderer.getDrawingBufferSize(this.#size);
    const target = this.#sky;
    // Leave room to drift across the background without any tiling.
    const width = Math.round(w * 1.14),
      height = Math.round(h * 1.14);
    if (target.width !== width || target.height !== height) {
      target.setSize(width, height);
      this.#size.set(width, height);
      renderer.setRenderTarget(target);
      renderer.render(this.#backdrop, this.#camera);
      renderer.setRenderTarget(null);
      this.#size.set(w, h);
    }
    const u = this.#pair.material.uniforms;
    for (const key of [
      'phase',
      'time',
      'roll',
      'shift',
      'tilt',
      'orbit',
      'after',
      'flash',
      'pulse',
    ] as const) {
      const uniform = u[key];
      if (uniform) uniform.value = frame[key];
    }
    if (u.zoom) u.zoom.value = Math.min(w / 2.97, h / 2.15) * frame.zoom;
    if (u.win) u.win.value = frame.wave;
    if (u.ratio) u.ratio.value = renderer.getPixelRatio();
    const bodies = u.star?.value as Float32Array;
    bodies.set(frame.stars[0]);
    bodies.set(frame.stars[1], 4);
    this.#particles.setDrawRange(0, frame.after > 0 ? 21800 : 16600);
    renderer.render(this.#scene, this.#camera);
  }
  dispose() {
    this.#sky.dispose();
    this.#quad.dispose();
    this.#particles.dispose();
    this.#dust.material.dispose();
    this.#pair.material.dispose();
    this.#backdrop.material.dispose();
  }
}
