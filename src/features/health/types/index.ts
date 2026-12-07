export const BMI_CATEGORIES = ['underweight', 'normal', 'overweight', 'obese'] as const
export type BMICategory = typeof BMI_CATEGORIES[number]
export const BMI_CUTOFFS = [18.5, 25, 30] as const

export interface BMIRecord {
  id: string
  weightKg: number
  heightCm: number
  bmi: number
  category: BMICategory
  date: number
}

export type BMIUnit = 'metric' | 'imperial'
export const BMI_FIELDS = {
  weight: { min: 20, max: 350, metric: 'kg', imperial: 'lb', factor: 0.45359237 },
  height: { min: 50, max: 280, metric: 'cm', imperial: 'in', factor: 2.54 },
} as const
export type BMIField = keyof typeof BMI_FIELDS

export function fromMetric(value: number, field: BMIField, unit: BMIUnit) {
  return unit === 'metric' ? value : value / BMI_FIELDS[field].factor
}

export function metricMeasurement(text: string, field: BMIField, unit: BMIUnit): number | null {
  const digits = text.trim().replace(/[\u09e6-\u09ef]/g, d => String(d.charCodeAt(0) - 0x9e6))
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(digits)) return null
  const { factor, min, max } = BMI_FIELDS[field]
  const input = Number(digits)
  // A converted endpoint is inclusive even if multiplication loses a bit of precision.
  if (input === fromMetric(min, field, unit)) return min
  if (input === fromMetric(max, field, unit)) return max
  const value = input * (unit === 'imperial' ? factor : 1)
  return Number.isFinite(value) && value >= min && value <= max ? value : null
}

export function measurementText(value: number, field: BMIField, unit: BMIUnit): string {
  const converted = fromMetric(value, field, unit)
  const rounded = String(Number(converted.toFixed(3)))
  const { min, max } = BMI_FIELDS[field]
  return value === min || value === max || metricMeasurement(rounded, field, unit) === null
    ? String(converted) : rounded
}

export function rawBMI(weightKg: number, heightCm: number): number | null {
  if (!Number.isFinite(weightKg) || !Number.isFinite(heightCm) || weightKg < BMI_FIELDS.weight.min
    || weightKg > BMI_FIELDS.weight.max || heightCm < BMI_FIELDS.height.min || heightCm > BMI_FIELDS.height.max) return null
  const area = heightCm * heightCm
  const raw = weightKg * 10_000 / area
  // Use cm directly and recognize exact cutoff weights before a floating-point division can shift them.
  return BMI_CUTOFFS.find(cutoff => weightKg === cutoff * area / 10_000) ?? raw
}

export function assessBMI(weightKg: number, heightCm: number): Pick<BMIRecord, 'bmi' | 'category'> | null {
  const raw = rawBMI(weightKg, heightCm)
  return raw === null ? null : { bmi: Math.round(raw * 10) / 10, category: getBMICategory(raw) }
}

export function calculateBMI(weightKg: number, heightCm: number): number {
  return assessBMI(weightKg, heightCm)?.bmi ?? 0
}

export function getBMICategory(bmi: number): BMICategory {
  if (bmi < BMI_CUTOFFS[0]) return 'underweight'
  if (bmi < BMI_CUTOFFS[1]) return 'normal'
  if (bmi < BMI_CUTOFFS[2]) return 'overweight'
  return 'obese'
}

export function bmiDisplayValue(bmi: number, raw: number | null): { value: number; belowCutoff: boolean } {
  if (raw === null || getBMICategory(raw) === getBMICategory(bmi)) return { value: bmi, belowCutoff: false }
  for (const digits of [2, 3]) {
    const value = Number(raw.toFixed(digits))
    if (getBMICategory(value) === getBMICategory(raw)) return { value, belowCutoff: false }
  }
  return { value: bmi, belowCutoff: true }
}
