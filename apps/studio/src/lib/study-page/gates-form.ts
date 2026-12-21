import type { Finding, gatesByGroup } from "../study-spec/gates";

type FormId = typeof gatesByGroup.forma[number];

// Serialized by Playwright. Keep helpers local and independent of the TS loader.
export function formGates(): Finding[] {
  const findings: Finding[] = [];
  const ctx = document.createElement("canvas").getContext("2d", {willReadFrequently:true})!;
  const { rgb, light, contrast, outside, intersects } = {
    rgb(color:string) {
      ctx.clearRect(0,0,1,1);
      ctx.fillStyle = color;
      ctx.fillRect(0,0,1,1);
      return ctx.getImageData(0,0,1,1).data;
    },
    light(color:Uint8ClampedArray) {
      return [0.2126,0.7152,0.0722].reduce((sum,weight,i)=>{
        const v=color[i]! / 255;
        return sum + weight * (v <= .04045 ? v / 12.92 : ((v+.055)/1.055)**2.4);
      },0);
    },
    contrast(el:Element, style:CSSStyleDeclaration) {
      const fg = rgb(el instanceof SVGElement ? style.fill : style.color);
      let bg = rgb("white");
      for (let p:Element|null=el; p; p=p.parentElement) {
        const fill = rgb(getComputedStyle(p).backgroundColor);
        if (fill[3] === 255) { bg=fill; break; }
      }
      // Text over a filled SVG cell uses the paint underneath the label.
      if (el instanceof SVGTextElement) {
        const r=el.getBoundingClientRect();
        for (const shape of el.ownerSVGElement!.querySelectorAll<SVGGeometryElement>("path,rect,circle")) {
          const m=shape.getScreenCTM(), fill=getComputedStyle(shape).fill;
          if (m && fill!=="none" && !shape.closest("defs") &&
            shape.isPointInFill(new DOMPoint(r.x+r.width/2,r.y+r.height/2).matrixTransform(m.inverse()))) bg=rgb(fill);
        }
      }
      for (let i=0;i<3;i++) fg[i] = bg[i]! + (fg[i]!-bg[i]!) * fg[3]! / 255;
      const a=light(fg), b=light(bg);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    },
    outside(a:DOMRect,b:DOMRect) {
      return a.left < b.left-1 || a.top < b.top-1 || a.right > b.right+1 || a.bottom > b.bottom+1;
    },
    intersects(a:DOMRect,b:DOMRect) {
      return Math.min(a.right,b.right)-Math.max(a.left,b.left)>2 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2;
    },
  };
  for (const slide of document.querySelectorAll<HTMLElement>("section[data-slide]")) {
    const lamina=slide.dataset.slide!;
    const frame=slide.getBoundingClientRect();
    const { flag } = {
      flag(el:Element,id:FormId,detalle:string,arreglo:string) {
        const bloque = el.closest<HTMLElement>("[data-block]")?.dataset.block ?? slide.querySelector<HTMLElement>("[data-block]")?.dataset.block;
        if (!findings.some(f=>f.lamina===lamina && f.bloque===bloque && f.id===id))
          findings.push({id,grupo:"forma",severidad:"bloquea",lamina,bloque,detalle,arreglo});
      },
    };
    const marks=slide.querySelectorAll("[data-brand-mark]");
    if (new Set(Array.from(marks,m=>m.getAttribute("data-brand-mark"))).size>1)
      flag(marks[0]!,"logos_todos_o_ninguno","Hay marcas con y sin logotipo.","Usa sólo los nombres o completa todos los logotipos.");
    const lines: {el:Element; box:DOMRect}[]=[];
    for (const el of [slide,...slide.querySelectorAll("*")]) {
      const cs=getComputedStyle(el), box=el.getBoundingClientRect();
      if (cs.clipPath==="inset(50%)" || !box.width || !box.height || cs.visibility==="hidden" || cs.opacity==="0" || el.closest("defs,clipPath")) continue;
      if (el instanceof HTMLElement) {
        if (outside(box,frame) || el===slide && (el.scrollHeight>el.clientHeight+1 || el.scrollWidth>el.clientWidth+1))
          flag(el,"desborde","El contenido sale de la lámina.","Reduce el contenido o reparte los bloques entre dos láminas.");
        if ((el.matches("[data-block],.ui-sheet,.ui-section,.ui-quote") || /hidden|clip|auto/.test(cs.overflow)) &&
            (el.scrollWidth>el.clientWidth+1 || el.scrollHeight>el.clientHeight+1))
          flag(el,"recorte","La caja corta su contenido.","Acorta el texto o asigna más espacio a la tarjeta.");
        if (parseFloat(cs.borderLeftWidth)>0 && rgb(cs.borderLeftColor)[3] &&
            (cs.borderLeftColor!==cs.borderRightColor || cs.borderLeftWidth!==cs.borderRightWidth))
          flag(el,"borde_izquierdo_color","La tarjeta tiene una raya lateral.","Usa un contorno uniforme.");
        if (cs.backgroundImage.includes("gradient") && el.closest("[data-block]"))
          flag(el,"gradiente_valor","El valor lleva un degradado.","Usa un color plano para cada valor.");
        if (el.hasAttribute("data-chart-slot")) {
          const drawing=el.querySelector("[data-poster]>svg,[data-plot] svg,[data-plot] canvas")?.getBoundingClientRect();
          if (!drawing || drawing.height<box.height*.85 || drawing.width<box.width*.85)
            flag(el,"grafica_llena","La gráfica ocupa menos del 85 % de su caja.","Amplía la gráfica hasta los límites del área.");
        }
        const children=Array.from(el.children).filter(c=>c instanceof HTMLElement && c.offsetHeight>0 && getComputedStyle(c).position!=="absolute");
        for (const [i,child] of children.entries()) {
          const a=child.getBoundingClientRect();
          const prior=children.slice(0,i).map(s=>s.getBoundingClientRect()).filter(b=>b.bottom<=a.top);
          if (prior.length && a.top-Math.max(...prior.map(b=>b.bottom))>80)
            flag(child,"hueco_80","Hay más de 80 px entre piezas.","Acerca las piezas o agrega evidencia en el espacio libre.");
          if (!child.matches(".ui-sheet,[data-block]")) continue;
          for (const sibling of children.slice(i+1)) {
            const b=sibling.getBoundingClientRect();
            if (intersects(a,b)) flag(sibling,"encimado","Dos piezas se superponen.","Sepáralas en la retícula.");
            if (Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top) && Math.abs(a.top-b.top)>3)
              flag(sibling,"desalineado","Las tarjetas empiezan a alturas distintas.","Alinea los inicios de la fila a menos de 3 px.");
          }
        }
      }
      if (el instanceof SVGElement && cs.fill.startsWith("url(") && el.ownerSVGElement?.querySelector("linearGradient,radialGradient"))
        flag(el,"gradiente_valor","Un valor usa un degradado SVG.","Cambia el relleno a un color plano.");
      if (el instanceof SVGSVGElement && !el.closest("[data-chart-slot]")) {
        const parent=el.closest(".ui-source-icon")?.parentElement ?? el.parentElement!;
        const inline = [...parent.childNodes].some(n=>n!==el && n.textContent?.trim());
        if (inline && !getComputedStyle(parent).flexDirection.startsWith("column") && getComputedStyle(parent).display!=="grid") {
          const type=getComputedStyle(parent);
          ctx.font=type.fontWeight+" "+type.fontSize+" "+type.fontFamily;
          if (box.height>ctx.measureText("H").actualBoundingBoxAscent*1.2+.5)
            flag(el,"icono_altura","El ícono rebasa la mayúscula.","Reduce el ícono en línea al tamaño de la letra.");
        }
      }
      if (el instanceof SVGElement && !(el instanceof SVGTextElement)) continue;
      const text=Array.from(el.childNodes).filter(n=>n.nodeType===3 && n.textContent?.trim());
      if (!text.length) continue;
      const threshold=parseFloat(cs.fontSize)>=(Number(cs.fontWeight)>=700 ? 18.66 : 24) ? 3 : 4.5;
      if (contrast(el,cs)<threshold)
        flag(el,"contraste","El texto no contrasta con su fondo.","Oscurece la tinta o aclara el fondo.");
      for (const node of text) {
        const range=document.createRange();
        range.selectNodeContents(node);
        for (const r of el instanceof SVGTextElement ? [box] : range.getClientRects()) {
          const boundary=el.closest("[data-chart-slot],.ui-sheet,.ui-quote,[data-block]") ?? slide;
          if (outside(r,boundary.getBoundingClientRect()))
            flag(el,"recorte","Una etiqueta rebasa el área visible.","Acorta la etiqueta o aumenta el margen de la gráfica.");
          if (lines.some(l=>l.el!==el && intersects(l.box,r)))
            flag(el,"encimado","Dos textos se enciman.","Reduce las etiquetas o aumenta la separación.");
          lines.push({el,box:r});
        }
      }
    }
  }
  return findings;
}
