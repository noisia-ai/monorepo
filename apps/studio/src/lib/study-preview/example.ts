// A fictional brief. No connection to a workspace, evidence store or real study.
export const recipe = ["cover-study", "tb-layers", "framework-layers", "three-up"] as const;
export type Language = "es-MX" | "en-US";
export type Page = { title:string; text:string[]; fields:Record<string,string> };

export function example(lang:Language):Page[] {
  const es=lang==="es-MX";
  const question=es?["¿Por qué elegir","una entrega en","bicicleta?"]:["Why choose","delivery by","bike?"];
  const sub=es?"Una tienda de barrio prueba una nueva forma de entregar pedidos.":"A neighborhood shop tries a new way to deliver orders.";
  const demo=es?"Estudio ficticio":"Fictional study";
  const market=es?"México":"Mexico";
  const period=es?"Noviembre de 2026":"November 2026";
  const side=es?["Impulsa (trigger)","Frena (barrier)"]:["Trigger","Barrier"];
  const pull=es?"Saber a qué hora llega el pedido permite salir de casa a tiempo.":"A reliable delivery time lets people plan when to leave home.";
  const push=es?"Una hora de entrega incierta obliga a quedarse en casa.":"An uncertain arrival time keeps people at home.";
  const layers=es?["Psicológico","Personal","Social","Cultural"]:["Psychological","Personal","Social","Cultural"];
  const headline=es?"La hora de llegada pesa más que el vehículo":"Arrival time matters more than the vehicle";
  const limit=es?"En este ejemplo, la espera cambia la decisión por cuatro razones.":"In this example, waiting shapes the decision in four ways.";
  const motives=es?[
    ["La tranquilidad de saber","Ver la hora de llegada reduce la inquietud después de pagar."],
    ["El costo de esperar","Un horario amplio complica la salida al trabajo."],
    ["Alguien puede recibir","Avisar a tiempo permite pedirle ayuda a un vecino."],
    ["La promesa de la tienda","En el barrio se espera que quien ofrece una hora la cumpla."]
  ] as const:[
    ["Peace of mind","Seeing an arrival time eases worry after checkout."],
    ["The cost of waiting","A wide delivery window can get in the way of leaving for work."],
    ["A neighbor can help","Advance notice lets people ask a neighbor to take the order."],
    ["The shop’s promise","People expect the neighborhood shop to keep the time it promises."]
  ] as const;
  const action=es?"¿Qué horario conviene probar al cobrar?":"Which delivery window should the shop test?";
  const steps=es?[
    ["Antes de pagar","Mostrar el horario","Comparar una hora estimada con una franja de entrega."],
    ["En camino","Avisar si cambia","Dar una nueva hora y ofrecer otra entrega si hay retraso."],
    ["Al recibir","Medir el resultado","Comparar entregas a tiempo y pedidos cancelados. La conversación por sí sola no mide ventas."]
  ] as const:[
    ["At checkout","Show a time","Compare an estimated arrival time with a delivery window."],
    ["In transit","Report delays","Give an updated time and offer to reschedule if the order is late."],
    ["At the door","Measure the outcome","Compare on-time deliveries and cancellations. Conversation alone cannot measure sales."]
  ] as const;
  return [
    {title:question.join(" "),text:[sub,["Faro Nueve",market,period].join(" · ")],fields:{
      EYEBROW:demo,QUESTION_LINE_1:question[0]!,QUESTION_LINE_2:question[1]!,ACCENT_WORD:question[2]!,
      SUBHEAD:sub,SUBJECT:"Faro Nueve",MARKET:market,PERIOD:period}},
    {title:"Triggers & Barriers",text:[side[0]+" · "+pull,side[1]+" · "+push,layers.join(" · ")],fields:{
      TITLE:"Triggers & Barriers",EYEBROW:es?"La decisión de entrega":"The delivery decision",
      TRIGGER_LABEL:side[0]!,BARRIER_LABEL:side[1]!,PULL_DESC:pull,BARRIER_DESC:push}},
    {title:headline,text:motives.map(([title,body],i)=>layers[i]+" · "+title+". "+body),fields:{
      TITLE:headline,SUBHEAD:limit,EYEBROW:es?"La espera":"Waiting",
      ...Object.fromEntries(motives.flatMap(([title,body],i)=>[
        ["D"+(i+1)+"_LABEL",layers[i]!],["D"+(i+1)+"_TITLE",title],["D"+(i+1)+"_BODY",body]]))}},
    {title:action,text:steps.map(([tag,title,body])=>tag+" · "+title+". "+body),fields:{
      TITLE:action,...Object.fromEntries(steps.flatMap(([tag,title,body],i)=>[
        ["COL"+(i+1)+"_TAG",tag],["COL"+(i+1)+"_TITLE",title],["COL"+(i+1)+"_BODY",body]]))}}
  ];
}
