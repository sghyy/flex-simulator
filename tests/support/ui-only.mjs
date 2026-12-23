// Lifecycle tests exercise real WebGL context creation, loading, Three.js
// resource management and DOM input. Skip shader work on CPU-only CI hosts.
// Never use this helper for image tests, shader checks or GPU benchmarks.
export async function uiOnly(page) {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    for (const method of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced'])
      gl[method] = () => {}
    const source = gl.shaderSource
    gl.shaderSource = function(shader) {
      const vertex = this.getShaderParameter(shader, this.SHADER_TYPE) === this.VERTEX_SHADER
      source.call(this, shader, '#version 300 es\n' + (vertex
        ? 'void main(){gl_Position=vec4(0.0);}'
        : 'precision mediump float; out vec4 c;void main(){c=vec4(0.0);}'))
    }
    Object.defineProperty(navigator,'connection',{value:{saveData:true},configurable:true})
  })
}
