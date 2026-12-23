// Single-stroke icons inherit the launcher’s hover and keyboard focus colors.
const paths = {
  show:'M3 5 12 2l9 3v13l-9 4-9-4z M3 5l9 4 9-4 M12 9v13 M7.5 3.5l9 3.5',
  lab:'M8 3h8 M10 3v6l-6 10a1.5 1.5 0 0 0 1.5 2h13a1.5 1.5 0 0 0 1.5-2L14 9V3 M7.3 14h9.4 M10 17.5h.2 M13 19h.2',
  replay:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M10 8l6 4-6 4z',
  settings:'M4 6h6m4 0h6M4 12h11m4 0h1M4 18h2m4 0h10 M14 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M19 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M10 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  about:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v6 M12 7v.4',
  locale:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20 M12 2C6 8 6 16 12 22 18 16 18 8 12 2',
  arrow:'M4 12h16m-6-6 6 6-6 6',
}

export function icon(id:keyof typeof paths) {
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  const path=document.createElementNS(ns,'path')
  path.setAttribute('d',paths[id])
  svg.append(path)
  return svg
}
