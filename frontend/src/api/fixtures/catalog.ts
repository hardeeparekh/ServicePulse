import type { Language, SimCatalog, SimOpCode, Severity } from '../types'

export const DEALERSHIP = {
  id: 'dlr-1',
  name: 'Lakeside Toyota',
  timezone: 'America/Chicago',
  auto_send_status_updates: true,
  auto_send_estimates: true,
  advisor_hold_threshold_cents: 50000,
}

export const ADVISOR = { id: 'adv-1', display_name: 'Maria Lopez' }

/** Price book standing in for menu_prices.json. Tax rate matches the backend spec. */
export const TAX_RATE = 0.0875

interface MenuItem {
  description: string
  parts_cents: number
  labor_cents: number
  parts_in_stock: boolean
}

export const MENU: Record<string, MenuItem> = {
  'BRK-PAD-FRT': { description: 'Replace front brake pads', parts_cents: 14900, labor_cents: 18000, parts_in_stock: true },
  'BRK-PAD-RR': { description: 'Replace rear brake pads', parts_cents: 13900, labor_cents: 18000, parts_in_stock: true },
  'BRK-RTR-FRT': { description: 'Replace front brake rotors', parts_cents: 24900, labor_cents: 9000, parts_in_stock: false },
  'TIRE-TREAD': { description: 'Replace tires (set of 4)', parts_cents: 68000, labor_cents: 12000, parts_in_stock: false },
  'BATT-CCA': { description: 'Replace battery', parts_cents: 21900, labor_cents: 4500, parts_in_stock: true },
  'WIPER-FRT': { description: 'Replace front wiper blades', parts_cents: 3900, labor_cents: 0, parts_in_stock: true },
  'FILTER-CABIN': { description: 'Replace cabin air filter', parts_cents: 4900, labor_cents: 3000, parts_in_stock: true },
  'FILTER-ENG-AIR': { description: 'Replace engine air filter', parts_cents: 3900, labor_cents: 3000, parts_in_stock: true },
  'BRAKE-FLUID-H2O': { description: 'Brake fluid exchange', parts_cents: 2900, labor_cents: 9000, parts_in_stock: true },
  LOF: { description: 'Oil and filter change', parts_cents: 4500, labor_cents: 4500, parts_in_stock: true },
  MPI: { description: 'Multi-point inspection', parts_cents: 0, labor_cents: 0, parts_in_stock: true },
}

interface SpecInfo {
  limit: number
  unit: string
  direction: 'min' | 'max'
}

export const SPECS: Record<string, SpecInfo> = {
  'BRK-PAD-FRT': { limit: 3, unit: 'mm', direction: 'min' },
  'BRK-PAD-RR': { limit: 3, unit: 'mm', direction: 'min' },
  'BRK-RTR-FRT': { limit: 26, unit: 'mm', direction: 'min' },
  'TIRE-TREAD': { limit: 2, unit: '32nds_in', direction: 'min' },
  'BATT-CCA': { limit: 65, unit: 'percent_of_rated', direction: 'min' },
  'BRAKE-FLUID-H2O': { limit: 3, unit: 'percent', direction: 'max' },
}

const NAMES: Record<string, { en: string; es: string }> = {
  'BRK-PAD-FRT': { en: 'Front brake pads', es: 'Pastillas de freno delanteras' },
  'BRK-PAD-RR': { en: 'Rear brake pads', es: 'Pastillas de freno traseras' },
  'BRK-RTR-FRT': { en: 'Front brake rotors', es: 'Discos de freno delanteros' },
  'TIRE-TREAD': { en: 'Tires', es: 'Neumáticos' },
  'BATT-CCA': { en: 'Battery', es: 'Batería' },
  'WIPER-FRT': { en: 'Wiper blades', es: 'Limpiaparabrisas' },
  'FILTER-CABIN': { en: 'Cabin air filter', es: 'Filtro de aire de cabina' },
  'FILTER-ENG-AIR': { en: 'Engine air filter', es: 'Filtro de aire del motor' },
  'BRAKE-FLUID-H2O': { en: 'Brake fluid', es: 'Líquido de frenos' },
}

const URGENCY_SENTENCE: Record<'now' | 'soon' | 'monitor', { en: string; es: string }> = {
  now: {
    en: "This item is at or past the factory limit. We recommend taking care of it during today's visit.",
    es: 'Este componente está en el límite de fábrica o lo ha superado. Recomendamos atenderlo en la visita de hoy.',
  },
  soon: {
    en: 'This item is close to the factory limit. It is safe for now, but plan on it in the next few months.',
    es: 'Este componente está cerca del límite de fábrica. Por ahora es seguro, pero conviene planearlo en los próximos meses.',
  },
  monitor: {
    en: 'This item is within normal range. No action needed today.',
    es: 'Este componente está dentro del rango normal. No se necesita ninguna acción hoy.',
  },
}

export function opName(opCode: string, lang: Language): string {
  return NAMES[opCode]?.[lang] ?? opCode
}

export function urgencyFor(severity: Severity): 'now' | 'soon' | 'monitor' {
  if (severity === 'green') return 'monitor'
  return severity === 'yellow' ? 'soon' : 'now'
}

/** Mirrors the backend template style: reading and limit only, plus the urgency sentence. */
export function explain(opCode: string, severity: Severity, reading: number | null, lang: Language): string {
  const spec = SPECS[opCode]
  const urgency = URGENCY_SENTENCE[urgencyFor(severity)][lang]
  const name = opName(opCode, lang)
  if (reading === null || !spec) return `${name}. ${urgency}`
  return lang === 'en'
    ? `${name} measure ${reading} ${spec.unit}; the factory limit is ${spec.limit} ${spec.unit}. ${urgency}`
    : `${name}: ${reading} ${spec.unit}; el límite de fábrica es ${spec.limit} ${spec.unit}. ${urgency}`
}

const op = (op_code: string, has_spec: boolean): SimOpCode => ({
  op_code,
  dms_label: op_code,
  customer_name_en: NAMES[op_code]?.en ?? op_code,
  menu_price_cents: (MENU[op_code]?.parts_cents ?? 0) + (MENU[op_code]?.labor_cents ?? 0),
  has_spec,
})

export const CATALOG: SimCatalog = {
  dealerships: [{ id: DEALERSHIP.id, name: DEALERSHIP.name }],
  customers: [
    {
      id: 'cust-1',
      first_name: 'Dana',
      phone_e164: '+15555550101',
      language: 'en',
      vehicles: [
        { id: 'veh-1', year: 2021, make: 'Toyota', model: 'RAV4', trim: 'XLE' },
        { id: 'veh-2', year: 2018, make: 'Toyota', model: 'Camry', trim: null },
      ],
    },
    {
      id: 'cust-2',
      first_name: 'Luis',
      phone_e164: '+15555550102',
      language: 'es',
      vehicles: [{ id: 'veh-3', year: 2019, make: 'Toyota', model: 'Tacoma', trim: 'SR5' }],
    },
  ],
  advisors: [ADVISOR],
  op_codes: Object.keys(MENU).map((code) => op(code, code in SPECS)),
  sample_notes: [
    { op_code: 'BRK-PAD-FRT', transcript: 'Front pads are down to about two millimeters, rotors look fine.', reading: 2, tech_severity: 'safety' },
    { op_code: 'BRK-PAD-RR', transcript: 'Rear pads at four millimeters, getting close.', reading: 4, tech_severity: 'yellow' },
    { op_code: 'BATT-CCA', transcript: 'Battery tested at sixty percent of rated, weak.', reading: 60, tech_severity: 'red' },
    { op_code: 'TIRE-TREAD', transcript: 'Tires have six thirty-seconds left, fine for now.', reading: 6, tech_severity: 'green' },
    { op_code: 'FILTER-CABIN', transcript: 'Cabin filter is dirty.', reading: null, tech_severity: 'yellow' },
  ],
}
