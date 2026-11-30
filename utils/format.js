function pad(num) {
  return num < 10 ? `0${num}` : `${num}`
}

function toDate(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function startOfDay(value) {
  const date = toDate(value) || new Date()
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function parseDateOnly(value) {
  if (!value) return null
  if (value instanceof Date) return startOfDay(value)
  const text = String(value).trim()
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text)
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  }
  return startOfDay(text)
}

function dateStringToTs(value) {
  const date = parseDateOnly(value)
  if (!date) return Date.now()
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0).getTime()
}

function dateSortTs(value) {
  const date = parseDateOnly(value)
  if (!date) return Number.MAX_SAFE_INTEGER
  return date.getTime()
}

function formatDateTime(value) {
  const date = toDate(value)
  if (!date) return '时间未知'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatDate(value) {
  const date = toDate(value) || parseDateOnly(value)
  if (!date) return '时间未知'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function toDateInput(value) {
  const label = formatDate(value)
  if (label === '时间未知') return formatDate(Date.now())
  return label
}

function normalizeDateInput(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  let match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(text)
  if (!match) match = /^(\d{4})(\d{2})(\d{2})$/.exec(text)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return ''
  return `${year}-${pad(month)}-${pad(day)}`
}

function formatMonthKey(value) {
  const date = toDate(value)
  if (!date) return 'unknown'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

function formatMonthLabel(value) {
  const date = toDate(value)
  if (!date) return '时间未知'
  return `${date.getFullYear()}年${date.getMonth() + 1}月`
}

function formatYear(value) {
  const date = toDate(value) || parseDateOnly(value)
  return date ? date.getFullYear() : null
}

function formatYearLabel(year) {
  return `${year}年`
}

function formatRange(start, end) {
  const a = toDate(start)
  const b = toDate(end)
  if (!a && !b) return ''
  if (a && b && formatDate(a) === formatDate(b)) return formatDate(a)
  if (a && b) return `${formatDate(a)} 至 ${formatDate(b)}`
  return formatDate(a || b)
}

const BODY_MAX = 1500

function excerpt(text, max) {
  const limit = max || 72
  const value = String(text || '').replace(/\s+/g, ' ').trim()
  if (!value) return ''
  return value.length <= limit ? value : `${value.slice(0, limit)}…`
}

function isLongBody(text) {
  const value = String(text || '')
  if (!value) return false
  return value.length > 180 || value.split('\n').length > 6
}

function daysTogether(since) {
  const start = parseDateOnly(since)
  if (!start) return null
  const today = startOfDay(new Date())
  const diff = Math.floor((today.getTime() - start.getTime()) / 86400000)
  if (diff < 0) return 0
  return diff + 1
}

function nextOccurrence(dateStr, yearly, from) {
  const start = parseDateOnly(dateStr)
  if (!start) return null
  const origin = startOfDay(from || new Date())
  if (!yearly) {
    return start.getTime() >= origin.getTime() ? start : null
  }
  let next = new Date(origin.getFullYear(), start.getMonth(), start.getDate())
  if (next.getTime() < origin.getTime()) {
    next = new Date(origin.getFullYear() + 1, start.getMonth(), start.getDate())
  }
  return next
}

function daysUntil(dateValue) {
  const target = startOfDay(dateValue)
  const today = startOfDay(new Date())
  return Math.round((target.getTime() - today.getTime()) / 86400000)
}

function countdownLabel(days) {
  if (days == null) return ''
  if (days === 0) return '就是今天'
  if (days === 1) return '还有 1 天'
  if (days > 1) return `还有 ${days} 天`
  if (days === -1) return '昨天'
  return `${Math.abs(days)} 天前`
}

function elapsedLabel(days) {
  if (days == null) return ''
  if (days <= 1) return '已经 1 天'
  return `已经 ${days} 天`
}

module.exports = {
  pad,
  toDate,
  startOfDay,
  parseDateOnly,
  dateStringToTs,
  dateSortTs,
  formatDateTime,
  formatDate,
  toDateInput,
  normalizeDateInput,
  formatMonthKey,
  formatMonthLabel,
  formatYear,
  formatYearLabel,
  formatRange,
  BODY_MAX,
  excerpt,
  isLongBody,
  daysTogether,
  nextOccurrence,
  daysUntil,
  countdownLabel,
  elapsedLabel
}
