import * as THREE from "three";
import type { OceanSky } from "./OceanSkyShader";

const blend = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
export function atmosphere(scene: THREE.Scene, sky: OceanSky) {
  const shaft = new THREE.ShaderMaterial({
    ...blend,
    uniforms: sky.uniforms,
    vertexShader: `varying float fade;varying vec2 coord;
 void main(){vec4 eye=modelViewMatrix*vec4(position,1.);
 fade=pow(abs(dot(normalize(normalMatrix*normal),normalize(eye.xyz))),1.6);
 coord=uv;gl_Position=projectionMatrix*eye;}`,
    fragmentShader: `varying float fade; varying vec2 coord;uniform vec3 sunColor;uniform float uTime,night;
 void main(){float fog=.93+.07*sin(22.*coord.x+coord.y*5.+uTime*.26);
 float strength=fade*exp(-2.*(1.-coord.y))*smoothstep(0.,.25,coord.y)*fog;
 gl_FragColor=vec4(sunColor,strength*(.125-.083*night));}`,
  });
  for (const [x, y, z] of [
    [-5.26, 5, -9.11],
    [5.26, 5, -9.11],
    [0, 11.35, 0],
  ]) {
    const origin = new THREE.Vector3(x, y, z),
      end = new THREE.Vector3(x * 0.34 - 1, 0.06, z < 0 ? 1 : 3);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 2.1, origin.distanceTo(end), 40, 1, true),
      shaft,
    );
    beam.position.lerpVectors(origin, end, 0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), origin.sub(end).normalize());
    scene.add(beam);
  }
  const points = new THREE.BufferGeometry(),
    positions = [];
  for (let index = 0; index < 900; index++)
    positions.push(Math.random() * 18 - 9, Math.random() * 8, Math.random() * 18 - 9);
  points.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  scene.add(
    new THREE.Points(
      points,
      new THREE.ShaderMaterial({
        ...blend,
        uniforms: sky.uniforms,
        vertexShader: `uniform float uTime;void main(){vec3 pos=position+.18*sin(position.zxy+uTime*.31);vec4 eye=modelViewMatrix*vec4(pos,1.);gl_Position=projectionMatrix*eye;gl_PointSize=clamp(17./max(.1,-eye.z),1.,5.);}`,
        fragmentShader: `void main(){float glow=1.-smoothstep(0.,.5,length(gl_PointCoord-.5));gl_FragColor=vec4(1.,.73,.36,glow*.4);}`,
      }),
    ),
  );
}
export function focusRing(radius: number) {
  const ring = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.6, radius * 2.6),
    new THREE.ShaderMaterial({
      ...blend,
      uniforms: { uTime: { value: 0 }, power: { value: 0 } },
      vertexShader: `varying vec2 coord;void main(){coord=(uv-.5)*2.6;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 coord;uniform float power,uTime;
 void main(){float dist=length(coord);float phase=fract(uTime*.65);
 float edge=1.-smoothstep(.003,.018,abs(dist-1.));float ripple=exp(-90.*abs(dist-1.-phase*.24));
 gl_FragColor=vec4(1.6,.84,.22,.23*exp(-10.*abs(dist-.86))+power*(edge+ripple*(1.-phase)));}`,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.023;
  return ring;
}
