const store = require('../../utils/store')
const { DATE_KIND_LABEL } = require('../../utils/models')
const { toDateInput, normalizeDateInput, parseDateOnly } = require('../../utils/format')

const KINDS = [
  { id: 'anniversary', label: DATE_KIND_LABEL.anniversary },
  { id: 'custom', label: DATE_KIND_LABEL.custom }
]

function countParts(item) {
  if (!item) return null
  const sinceDays = item.sinceDays > 0 ? item.sinceDays : null
  const upcoming = item.daysLeft != null && item.daysLeft > 0
  const origin = parseDateOnly(item.date)
  return {
    ...item,
    today: item.daysLeft === 0,
    hasSince: sinceDays != null,
    sinceNum: sinceDays != null ? String(sinceDays) : '',
    hasUntil: upcoming,
    untilNum: upcoming ? String(item.daysLeft) : '',
    pair: sinceDays != null && (upcoming || item.daysLeft === 0),
    year: origin ? String(origin.getFullYear()) : '',
    mdLong: origin ? `${origin.getMonth() + 1}月${origin.getDate()}日` : (item.dateLabel || ''),
    sortKey: item.date || ''
  }
}

Page({
  data: {
    togetherSince: '',
    togetherDraft: '',
    togetherDays: null,
    togetherLabel: '',
    dates: [],
    today: '',
    kinds: KINDS,
    adding: false,
    draftId: '',
    draftTitle: '',
    draftDate: '',
    draftKind: 'anniversary',
    draftKindLabel: DATE_KIND_LABEL.anniversary,
    draftYearly: true
  },

  onShow() {
    this.reload()
  },

  reload() {
    const board = store.getDateBoard()
    this.setData({
      togetherSince: board.togetherSince,
      togetherDays: board.togetherDays,
      togetherLabel: board.togetherLabel,
      dates: (board.dates || []).map(countParts).filter(Boolean).sort((a, b) => String(a.sortKey).localeCompare(String(b.sortKey))),
      today: toDateInput(Date.now()),
      togetherDraft: board.togetherSince
    })
  },

  onTogetherInput(event) {
    this.setData({ togetherDraft: event.detail.value, togetherSince: event.detail.value })
  },

  commitTogether() {
    const date = normalizeDateInput(this.data.togetherDraft)
    if (!this.data.togetherDraft || !String(this.data.togetherDraft).trim()) {
      store.updateProfile({ togetherSince: '' })
      this.reload()
      return
    }
    if (!date) {
      wx.showToast({ title: '请写成 2024-05-20', icon: 'none' })
      return
    }
    store.updateProfile({ togetherSince: date })
    this.reload()
  },

  onTogether(event) {
    store.updateProfile({ togetherSince: event.detail.value })
    this.reload()
  },

  clearTogether() {
    store.updateProfile({ togetherSince: '' })
    this.reload()
  },

  openAdd(event) {
    const kind = (event.currentTarget.dataset.kind) || 'anniversary'
    this.setData({
      adding: true,
      draftId: '',
      draftTitle: '',
      draftDate: '',
      draftKind: kind,
      draftKindLabel: DATE_KIND_LABEL[kind] || DATE_KIND_LABEL.anniversary,
      draftYearly: kind !== 'custom'
    })
  },

  openEdit(event) {
    const id = event.currentTarget.dataset.id
    if (!id || id === 'together') {
      wx.showToast({ title: '见面那天请在上方改', icon: 'none' })
      return
    }
    const item = (this.data.dates || []).find((row) => row.id === id)
    if (!item) return
    const kind = item.kind === 'meet' ? (item.yearly ? 'anniversary' : 'custom') : (item.kind || 'anniversary')
    this.setData({
      adding: true,
      draftId: id,
      draftTitle: item.title || '',
      draftDate: normalizeDateInput(item.date) || item.dateLabel || '',
      draftKind: kind,
      draftKindLabel: DATE_KIND_LABEL[kind] || DATE_KIND_LABEL.anniversary,
      draftYearly: !!item.yearly
    })
  },

  closeAdd() {
    this.setData({ adding: false, draftId: '' })
  },

  onDraftTitle(event) {
    this.setData({ draftTitle: event.detail.value })
  },

  onDraftDate(event) {
    this.setData({ draftDate: event.detail.value })
  },

  onDraftDateText(event) {
    this.setData({ draftDate: event.detail.value })
  },

  onDraftKind(event) {
    const kind = event.currentTarget.dataset.kind
    this.setData({
      draftKind: kind,
      draftKindLabel: DATE_KIND_LABEL[kind],
      draftYearly: kind === 'anniversary'
    })
  },

  toggleYearly() {
    this.setData({ draftYearly: !this.data.draftYearly })
  },

  saveDate() {
    const date = normalizeDateInput(this.data.draftDate)
    if (!date) {
      wx.showToast({ title: '日子请写成 2024-05-20', icon: 'none' })
      return
    }
    const payload = {
      title: this.data.draftTitle || this.data.draftKindLabel,
      date,
      kind: this.data.draftKind === 'meet' ? 'anniversary' : this.data.draftKind,
      yearly: this.data.draftYearly
    }
    if (this.data.draftId) {
      store.updateQuietDate(this.data.draftId, payload)
    } else {
      store.addQuietDate(payload)
    }
    this.setData({ adding: false, draftId: '' })
    this.reload()
  },

  removeDate(event) {
    const { id } = event.currentTarget.dataset
    if (!id || id === 'together') return
    wx.showModal({
      title: '去掉这个日子',
      content: '只是不再倒数，不会删掉故事。',
      confirmColor: '#C43C2C',
      success: (res) => {
        if (!res.confirm) return
        store.deleteQuietDate(id)
        this.reload()
      }
    })
  },

  noop() {}
})
