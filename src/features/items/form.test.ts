import { describe, expect, it } from 'vitest';
import { createDuplicateItemForm, createItemForm, hydrateItemCreationForm, productDetailsPayload } from './form';
import type { Item } from './types';

describe('product details', () => {
  it('keeps optional details empty for legacy products', () => {
    const form = createItemForm();
    expect(productDetailsPayload(form)).toEqual({characteristics_v2:[],supplier_id:null,description:null,technical_notes:null,structured_attributes:{},weight:null,weight_unit:'kg',length:null,width:null,height:null,dimension_unit:'cm'});
    expect(form.unit).toBe('un');
  });
  it('separates sale units, physical dimensions and structured characteristics', () => {
    const form = {...createItemForm(),unit:'un',weight:'1,25',length:'30',description:'  Completa  ',technical_notes:'  Refrigerante  ',structured_attributes:'Diametro: 1/2\nMaterial: Cobre',supplier_id:'provider'};
    expect(productDetailsPayload(form)).toMatchObject({supplier_id:'provider',weight:1.25,length:30,description:'Completa',technical_notes:'Refrigerante',structured_attributes:{Diametro:'1/2',Material:'Cobre'}});
    expect(form.unit).toBe('un');
  });
  it.each(['-1','Infinity','NaN','abc'])('rejects invalid physical measurements %s', value => {
    expect(() => productDetailsPayload({...createItemForm(),weight:value})).toThrow('mayor o igual a cero');
    expect(() => productDetailsPayload({...createItemForm(),width:value})).toThrow('mayor o igual a cero');
  });
  it.each(['Sin valor','Color:',' : Sin nombre','Color: rojo\ncolor: azul'])('rejects ambiguous characteristics %s', structured_attributes => {
    expect(() => productDetailsPayload({...createItemForm(),structured_attributes})).toThrow();
  });
  it("copies only product detail and restores duplicate identity after a reload", () => {
    const item: Item = { id: "source", sku: "123", name: "Manguera", supplier: "Proveedor", supplier_id: "supplier",
      brand: "Marca", model: "Modelo", attributes: "3/4", description: "Solo ficha", technical_notes: "Interno", structured_attributes: { Material: "PVC" },
      unit: "m", category: "Mangueras", demand_profile: "LOW", demand_monthly_estimate: 8, is_active: true };
    const form = createDuplicateItemForm(item, "operation");
    const hydrated = { ...createItemForm(), ...JSON.parse(JSON.stringify(form)) };
    expect(hydrated).toMatchObject({ sku: "", duplicate_source_sku: "123", initial_operation_id: "operation",
      name: "Manguera", unit: "m", attributes: "3/4", description: "Solo ficha", initial_stock: "", initial_cost: "", initial_aliases: "", initial_prices: {} });
    expect(productDetailsPayload(hydrated)).toEqual(productDetailsPayload(createItemForm(item)));
  });
  it("preserves a pending payload created before characteristics were introduced",()=>{
    const old = hydrateItemCreationForm({name:"Manguera",attributes:"3/8"},true);
    expect(old.characteristics_v2).toBeUndefined();
    expect(old.initial_unknown_cost_confirmed).toBeUndefined();
    expect(productDetailsPayload(old)).not.toHaveProperty("characteristics_v2");
  });
  it("does not replace older details without a confirmed conversion",()=>{
    const legacy = hydrateItemCreationForm({name:"Manguera",attributes:"3/8"});
    expect(legacy.characteristics_v2).toBeNull();
    expect(productDetailsPayload(legacy)).toMatchObject({characteristics_v2:null});
    expect(()=>productDetailsPayload({...legacy,characteristics_v2:[]})).toThrow(/Confirmá la revisión/);
    const confirmed=productDetailsPayload({...legacy,characteristics_v2:[{key:"diametro",label:"Diámetro",value:"3/8",unit:"pulg",order:1,commercial:true}],legacy_characteristics_confirmed:true});
    expect(confirmed.characteristics_v2).toMatchObject([{value:"3/8",unit:"pulg"}]);
  });

});
