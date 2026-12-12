import * as THREE from "three";
import type { AtmospherePreset } from "../types";

const palettes = {
  morning: [0x348bce, 0xffefd0, 0x087c94, 0xfff2cd, 0, 0.32, 1.65],
  sunset: [0x533875, 0xff9b4d, 0x194464, 0xffbf69, 0, 0.067, 1.07],
  night: [0x05091f, 0x314774, 0x071a30, 0xb7dbff, 1, 0.21, 0.36],
};
const shared = `
 varying vec3 vWorld;
 uniform vec3 zenith,horizon,water,sunColor;
 uniform float uTime,night,elevation;
 float hash(vec2 point){
   vec3 seed=fract(point.xyx*.1031);
   seed+=dot(seed,seed.yzx+33.33);
   return fract((seed.x+seed.y)*seed.z);
 }
 float noise(vec2 point){
   vec2 cell=floor(point), blend=fract(point);
   blend=blend*blend*(3.-2.*blend);
   return mix(mix(hash(cell),hash(cell+vec2(1,0)),blend.x),mix(hash(cell+vec2(0,1)),hash(cell+1.),blend.x),blend.y);
 }
 float fbm(vec2 point){
   return .55*noise(point)+.28*noise(point*2.11)+.17*noise(point*4.31);
 }
 vec3 sky(float altitude){return mix(horizon,zenith,1.-exp(-max(altitude,0.)*4.5));}
 vec3 sun(){return normalize(vec3(.29,elevation,-1.));}
`;
const sky = `
 void main(){
   vec3 ray=normalize(vWorld-cameraPosition);
   vec2 cloud=ray.xz/max(.04,ray.y+.12)*vec2(1.4,4.2);
   float mist=smoothstep(.44,.82,fbm(cloud+uTime*.009));
   vec3 color=mix(sky(ray.y),horizon*1.22,mist*.55*(1.-night));
   float radius=length(ray-sun());
   color+=sunColor*(exp(-radius*6.)*(1.45-night)+6.*(1.-smoothstep(.031,.034,radius)));
   vec2 field=vec2(atan(ray.x,ray.z),asin(ray.y))*185.;
   float star=hash(floor(field));
   float disk=1.-smoothstep(.0,.21,length(fract(field)-.5));
   float band=exp(-abs(ray.y-.5-ray.x*.39)*9.);
   color+=night*(disk*step(.978,star)*(1.2+.6*sin(uTime*1.7+star*900.))+band*fbm(field*.035)*vec3(.12,.14,.26));
   gl_FragColor=vec4(color,1.);
 }`;
const ocean = `
 void main(){
   vec3 viewDir=normalize(cameraPosition-vWorld);
   vec2 wave=vWorld.xz*vec2(.54,2.5);
   float drift=uTime*.42;
   vec2 slope=vec2(fbm(wave+vec2(drift,-drift)),fbm(wave.yx*1.63+drift))-.5;
   vec3 norm=normalize(vec3(slope.x*.6,1.,slope.y*.8));
   vec3 reflected=reflect(-viewDir,norm);
   float fresnel=pow(1.-clamp(dot(norm,viewDir),0.,1.),4.);
   vec3 color=mix(water*(.88+slope.y),sky(abs(reflected.y)),.18+.67*fresnel);
   float glint=max(dot(reflected,sun()),0.);
   color+=sunColor*(pow(glint,65.)*.75+pow(glint,780.)*5.);
   gl_FragColor=vec4(mix(color,horizon,smoothstep(58.,220.,length(cameraPosition-vWorld))),1.);
 }`;
export class OceanSky {
  readonly uniforms = {
    uTime: { value: 0 },
    zenith: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    water: { value: new THREE.Color() },
    sunColor: { value: new THREE.Color() },
    night: { value: 0 },
    elevation: { value: 0 },
  };
  readonly ambient = new THREE.HemisphereLight(0xffefd8, 0xd39a78);
  readonly key = new THREE.DirectionalLight();
  private current = palettes.sunset.slice();
  private from = this.current.slice();
  private target = palettes.sunset;
  private elapsed = 1.2;
  private colors = [
    this.uniforms.zenith,
    this.uniforms.horizon,
    this.uniforms.water,
    this.uniforms.sunColor,
  ];
  constructor(scene: THREE.Scene) {
    const material = (fragment: string) =>
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        side: THREE.DoubleSide,
        vertexShader: `varying vec3 vWorld;void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`,
        fragmentShader: shared + fragment,
      });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), material(ocean));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -1.4;
    this.key.position.set(7, 9, -14);
    this.key.castShadow = true;
    Object.assign(this.key.shadow.camera, {
      left: -12,
      right: 12,
      top: 12,
      bottom: -12,
      near: 0.5,
      far: 40,
    });
    this.key.shadow.camera.updateProjectionMatrix();
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.normalBias = 0.018;
    scene.add(
      new THREE.Mesh(new THREE.SphereGeometry(310, 48, 32), material(sky)),
      sea,
      this.key,
      this.ambient,
    );
    this.update(0, 0, 1);
  }
  set(preset: AtmospherePreset) {
    this.from = this.current.slice();
    this.target = palettes[preset];
    this.elapsed = 0;
  }
  update(delta: number, time: number, dim: number) {
    this.uniforms.uTime.value = time;
    if (this.elapsed <= 1.2) {
      this.elapsed += delta;
      const fraction = THREE.MathUtils.smoothstep(this.elapsed, 0, 1.2);
      this.colors.forEach((uniform, index) => {
        uniform.value.setHex(this.from[index]).lerp(new THREE.Color(this.target[index]), fraction);
        this.current[index] = uniform.value.getHex();
      });
      for (let index = 4; index < 7; index++)
        this.current[index] = THREE.MathUtils.lerp(this.from[index], this.target[index], fraction);
      this.uniforms.night.value = this.current[4];
      this.uniforms.elevation.value = this.current[5];
      this.key.color.copy(this.uniforms.sunColor.value);
      this.ambient.color.copy(this.uniforms.horizon.value).lerp(new THREE.Color(0xffffff), 0.58);
    }
    this.key.intensity = this.current[6] * 1.7 * dim;
    this.ambient.intensity = this.current[6] * dim;
  }
}
