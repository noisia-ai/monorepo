import assert from "node:assert/strict";
import { test } from "node:test";
import { studyFormFromBriefV1 } from "./signal-study-api";

const form = {name:"",kind:"category" as const,subject:"",category:"",own_brand:"",competitors:"",alternatives:"",guided:true};
const brief = {
  brandName:"Luna Azul", title:"Elección de café",
  answers:{
    brand_subject:"Luna Azul: el consumo en casa", industry:"Café",
    competitors:"Directos: Sol, Café Dos, Tres. Segundo nivel: Cuatro, Cinco y Seis. Alternativa en casa: Siete (incluido Ocho). Más la categoría en general.",
  },
};
test("a comparison brief separates the brand, subject, labelled competition and alternatives",()=>{
  const filled=studyFormFromBriefV1(form,brief);
  assert.deepEqual(filled,{...form,kind:"own_brand",name:brief.title,subject:brief.answers.brand_subject,category:"Café",
    own_brand:"Luna Azul",competitors:"Sol\nCafé Dos\nTres\nCuatro\nCinco\nSeis",alternatives:"Siete\nOcho"});
  assert.equal(studyFormFromBriefV1(form,{title:"Ejemplo",answers:brief.answers}).own_brand,"Luna Azul");
});
test("explicit scope, existing choices, acronyms and names survive brief defaults",()=>{
  const answers={...brief.answers,study_subject:"whole_category",competitors:"Direct: E, F, G. Second tier: H & I, E. Alternatives: J (including K). Plus the category."};
  const filled=studyFormFromBriefV1(form,{...brief,answers});
  assert.equal(filled.kind,"category");
  assert.equal(filled.competitors,"E\nF\nG\nH & I");
  assert.equal(filled.alternatives,"J\nK");
  const edited={...form,guided:false,alternatives:"Otra",own_brand:"Azul",competitors:"Norte"};
  assert.deepEqual(studyFormFromBriefV1(edited,brief),{...edited,subject:brief.answers.brand_subject,category:"Café",name:brief.title});
});
test("stored single-choice lists distinguish brand studies from explicit category scope",()=>{
  for (const [study_subject,kind] of [
    [["brand_vs_competitors"],"own_brand"],[["my_brand"],"own_brand"],[[],"own_brand"],[["whole_category"],"category"]
  ] as const) {
    const filled=studyFormFromBriefV1(form,{...brief,answers:{...brief.answers,study_subject}});
    assert.equal(filled.kind,kind);
  }
});
test("a label on its own line keeps the next names and leaves category notes out",()=>{
  const competitors="Directos: A, B, C. Segundo nivel: D, E, F. Alternativa en casa:\nG (incluido H). Más la categoría en general. No hay otras marcas relevantes.";
  const filled=studyFormFromBriefV1(form,{...brief,answers:{...brief.answers,competitors}});
  assert.equal(filled.competitors,"A\nB\nC\nD\nE\nF");
  assert.equal(filled.alternatives,"G\nH");
});
