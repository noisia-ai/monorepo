import assert from "node:assert/strict";
import test from "node:test";

import { closestIndustry, industryNamed, INDUSTRY_OPTIONS } from "./industry-catalog";

test("an industry is found by its name or by one of its aliases, whatever its case", () => {
  assert.equal(industryNamed("technology"), "Technology");
  assert.equal(industryNamed("  Tecnología "), "Technology");
  assert.equal(industryNamed("Banca"), "Financial Services");
  // Written in other words, it is not in the catalog.
  assert.equal(industryNamed("Data Centers / Infraestructura tecnológica"), null);
  assert.equal(industryNamed(""), null);
});

test("an industry written in other words gets the closest one of the catalog as a hint", () => {
  assert.equal(closestIndustry("Data Centers / Infraestructura tecnológica"), "Technology");
  assert.equal(closestIndustry("Servicios financieros y seguros"), "Financial Services");
  assert.equal(closestIndustry("Industria automotriz"), "Automotive & Mobility");
  assert.equal(closestIndustry("telecomunicaciones"), "Telecom & Media");
  // The catalog covers what a consumer brand is usually in, found by what people call it.
  assert.equal(closestIndustry("Juguetes"), "Toys & Games");
  assert.equal(closestIndustry("Cerveza artesanal"), "Alcoholic Beverages");
  assert.equal(closestIndustry("Casa de apuestas"), "Sports Betting & iGaming");
  assert.equal(closestIndustry("Videojuegos"), "Gaming & Esports");
  assert.equal(new Set(INDUSTRY_OPTIONS).size, INDUSTRY_OPTIONS.length, "no industry is listed twice");
  for (const industry of INDUSTRY_OPTIONS) assert.equal(closestIndustry(industry), industry, industry);
});

test("with nothing close, or with two as close, there is no hint: a wrong one is worse than none", () => {
  assert.equal(closestIndustry("Freidoras de aire"), null);
  assert.equal(closestIndustry("Minería"), null);
  // "Industry" says nothing about which one.
  assert.equal(closestIndustry("Industria"), null);
  assert.equal(closestIndustry("Sector de servicios en general"), null);
  // Retail and Fashion fit as well as each other.
  assert.equal(closestIndustry("Retail de moda"), null);
  assert.equal(closestIndustry(""), null);
});
