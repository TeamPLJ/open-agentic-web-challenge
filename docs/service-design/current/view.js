for(const area of document.querySelectorAll('.chart')){
 const svg=area.querySelector('svg'),base=svg.viewBox.baseVal.width;let start
 const toggle=()=>area.classList.toggle('wide',area.scrollWidth>area.clientWidth+1)
 new ResizeObserver(toggle).observe(svg)
 area.onpointerdown=e=>{if(area.scrollWidth>area.clientWidth+1 && !e.target.closest('a')){start=[e.clientX,area.scrollLeft];area.setPointerCapture(e.pointerId)}}
 area.onpointermove=e=>{if(start)area.scrollLeft=start[1]+start[0]-e.clientX}
 area.onlostpointercapture=()=>start=null
 for(const b of document.querySelectorAll('button[data-zoom]'))b.addEventListener('click',()=>{const factor=Number(b.dataset.zoom);let width=factor?Math.max(180,Math.min(5*base,svg.getBoundingClientRect().width*factor)):Math.min(area.clientWidth,area.classList.contains('arch')?Infinity:base);svg.style.minWidth='0';svg.style.maxWidth='none';svg.style.width=width+'px';toggle()})
}