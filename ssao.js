import * as T from './three.module.min.js'

// View-space hemisphere obscurance, using the same depth buffer as the beauty pass.
export function ssao(renderer) {
  if (!renderer.extensions.has('EXT_color_buffer_float')) return null
  const target = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1),
    type: T.HalfFloatType,
    samples: Math.min(4, renderer.capabilities.maxSamples),
  })
  const uniforms = {
    colorBuffer: { value: target.texture },
    zBuffer: { value: target.depthTexture },
    inverseProjection: { value: new T.Matrix4() },
    pixel: { value: new T.Vector2() },
  }
  const material = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 tex;
      void main(){tex=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      uniform sampler2D colorBuffer, zBuffer;
      uniform mat4 inverseProjection;
      uniform vec2 pixel;
      varying vec2 tex;
      vec3 positionAt(vec2 uv){
        vec4 p=inverseProjection*vec4(uv*2.-1.,texture2D(zBuffer,uv).x*2.-1.,1.);
        return p.xyz/p.w;
      }
      void main(){
        vec3 pos=positionAt(tex);
        vec3 dx=dFdx(pos), dy=dFdy(pos);
        vec3 n=normalize(cross(dx,dy));
        float occlusion=0.;
        float radius=clamp(.18/max(length(dx),.0001),3.,42.);
        if(-pos.z<130. && length(dx)<.3 && length(dy)<.3){
          vec2 v=vec2(1.,0.);
          for(int i=0;i<16;i++){
            float r=(float(i)+1.)/16.;
            vec2 offset=round(v*(1.+radius*r*r))*pixel;
            vec3 delta=positionAt(tex+offset)-pos;
            float d=max(.0001,length(delta));
            occlusion+=max(0.,dot(n,delta)/d-.13)*(1.-smoothstep(.02,.28,d));
            v=mat2(-.737,.675,-.675,-.737)*v;
          }
        }
        gl_FragColor=texture2D(colorBuffer,tex);
        gl_FragColor.rgb*=1.-min(.45,occlusion*.095);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const size = new T.Vector2()
  const draw = (scene, camera) => {
    renderer.getDrawingBufferSize(size)
    target.setSize(size.x, size.y)
    uniforms.pixel.value.set(1 / size.x, 1 / size.y)
    uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.render(quad, screen)
  }
  // The offscreen pass uses linear output. Compiling for the canvas first
  // creates different programs and forces synchronous linking on first use.
  draw.prepare=async(scene,camera)=>{
    const previous=renderer.getRenderTarget()
    try{
      renderer.getDrawingBufferSize(size)
      target.setSize(size.x,size.y)
      renderer.setRenderTarget(target)
      await renderer.compileAsync(scene,camera)
    }finally{renderer.setRenderTarget(previous)}
    await renderer.compileAsync(quad,screen)
  }
  return draw
}
