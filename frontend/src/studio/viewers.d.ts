declare module '*-navigated-viewer.production.min.js' {
  type Canvas = {
    resized?: () => void,
    zoom: (level?: 'fit-viewport' | number) => number,
    addMarker: (id: string, marker: string) => void,
  }
  export default class Viewer {
    constructor(options: { container: HTMLElement, decisionTable?: object })
    importXML(xml: string, callback?: (err: Error | null) => void): Promise<unknown>
    get(name: 'canvas'): Canvas
    destroy(): void
  }
}
