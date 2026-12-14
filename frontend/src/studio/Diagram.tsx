import { useEffect, useRef, useState } from 'react'
import { Download, Maximize, Minus, Plus } from 'lucide-react'
import type { Definition, Work } from './data'
import 'bpmn-js/dist/assets/diagram-js.css'
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css'
import 'cmmn-js/dist/assets/cmmn-font/css/cmmn.css'
import 'dmn-js/dist/assets/dmn-js-shared.css'
import 'dmn-js/dist/assets/dmn-js-decision-table.css'
import 'dmn-js/dist/assets/dmn-font/css/dmn.css'

const loaders = {
  BPMN: () => import('bpmn-js/dist/bpmn-navigated-viewer.production.min.js'),
  DMN: () => import('dmn-js/dist/dmn-navigated-viewer.production.min.js'),
  CMMN: () => import('cmmn-js/dist/cmmn-navigated-viewer.production.min.js'),
}

export function Diagram({ definition, tasks = [] }: { definition: Definition, tasks?: Work[] }) {
  const { model, xml } = definition
  const host = useRef<HTMLDivElement>(null)
  const zoom = useRef<((factor?: number) => void) | null>(null)
  const [error, setError] = useState(false)
  const active = tasks.map(t => t.index).join(',')
  useEffect(() => {
    const element = host.current!
    const root = document.createElement('div')
    element.appendChild(root)
    let destroy: (() => void) | undefined
    let done = false
    setError(false)
    async function render() {
      const { default: Viewer } = await loaders[model.kind]()
      if (done) return
      const viewer = new Viewer({ container: root })
      destroy = () => viewer.destroy()
      if (model.kind === 'CMMN') {
        await new Promise<void>((resolve,reject) => viewer.importXML(xml, err => err ? reject(err) : resolve()))
      } else {
        await viewer.importXML(xml)
      }
      if (done || model.kind === 'DMN') return
      const canvas = viewer.get('canvas')
      zoom.current = factor => {
        if (done || !element.clientWidth || !element.clientHeight) return
        if (!factor) {
          canvas.resized?.()
          canvas.zoom('fit-viewport')
        } else {
          const scale = canvas.zoom() * factor
          if (Number.isFinite(scale)) canvas.zoom(Math.min(4,Math.max(0.08,scale)))
        }
      }
      const observer = new ResizeObserver(() => zoom.current?.())
      observer.observe(element)
      destroy = () => { observer.disconnect(); viewer.destroy() }
      zoom.current()
      if (active) for (const index of active.split(',')) {
        canvas.addMarker((model.kind === 'CMMN' ? 'item' : 'task') + index, 'current-task')
      }
    }
    void render().catch(() => { if (!done) setError(true) })
    return () => { done = true; zoom.current = null; destroy?.(); root.remove() }
  }, [xml, model.kind, active])

  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }))
    a.download = model.key + '-v' + definition.version + '.' + (model.kind === 'BPMN' ? 'bpmn20.xml' : model.kind.toLowerCase())
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return <div className="s-diagram">
    <div className="spread"><small>{model.kind} · {active ? 'Active tasks in green' : 'Flowable model'}</small>
      <button type="button" className="s-text" onClick={download}><Download/>Export XML</button></div>
    {model.kind !== 'DMN' && <div className="row s-zoom">
      <button type="button" className="icon" aria-label="Zoom out" onClick={() => zoom.current?.(0.75)}><Minus/></button>
      <button type="button" className="icon" aria-label="Fit diagram" onClick={() => zoom.current?.()}><Maximize/></button>
      <button type="button" className="icon" aria-label="Zoom in" onClick={() => zoom.current?.(1.33)}><Plus/></button>
    </div>}
    {error && <p role="alert">Preview unavailable. Export the definition to inspect the XML.</p>}
    <div ref={host} className={'s-canvas ' + model.kind} aria-label={model.kind + ' diagram'}/>
  </div>
}
