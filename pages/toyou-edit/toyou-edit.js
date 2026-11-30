const store = require('../../utils/store')
const { createId } = require('../../utils/id')
const { dateStringToTs, toDateInput, BODY_MAX } = require('../../utils/format')

const MAX_PHOTOS = 9

Page({
  data: {
    entryId: '',
    bodyMax: BODY_MAX,
    body: '',
    date: '',
    today: '',
    dateId: '',
    photos: [],
    photoIds: [],
    saving: false
  },

  onLoad(query) {
    const today = toDateInput(Date.now())
    const entryId = query.id || ''
    if (entryId) {
      const entry = store.getEntry(entryId)
      if (!entry || entry.type !== 'toyou') {
        wx.showToast({ title: '这一句不在了', icon: 'none' })
        setTimeout(() => wx.navigateBack(), 400)
        return
      }
      this.setData({
        entryId: entry.id,
        body: entry.body || '',
        today,
        date: entry.dated !== false ? toDateInput(entry.happenedAt) : '',
        dateId: entry.dateId || '',
        photoIds: entry.photoIds || []
      })
      wx.setNavigationBarTitle({ title: '改这一句' })
    } else {
      this.setData({ today, date: '', dateId: '', body: '', photoIds: [] })
    }
    this.refreshPhotos()
  },

  refreshPhotos() {
    const photos = (this.data.photoIds || [])
      .map((id) => {
        const photo = store.getPhoto(id)
        return photo ? store.decoratePhoto(photo) : null
      })
      .filter(Boolean)
    this.setData({ photos })
  },

  onBody(event) {
    this.setData({ body: event.detail.value })
  },

  onDate(event) {
    this.setData({ date: event.detail.value, dateId: '' })
  },

  clearDate() {
    this.setData({ date: '', dateId: '' })
  },

  choosePhotos() {
    const remain = MAX_PHOTOS - this.data.photos.length
    if (remain <= 0) {
      wx.showToast({ title: '最多 9 张', icon: 'none' })
      return
    }
    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => this.importFiles(res.tempFiles || [])
    })
  },

  importFiles(files) {
    if (!files.length) return
    const added = files.map((file) => {
      const id = createId('p')
      return {
        id,
        filePath: store.savePhotoFile(file.tempFilePath, id),
        importedAt: Date.now(),
        shotAt: Date.now(),
        width: file.width || 0,
        height: file.height || 0,
        size: file.size || 0,
        mediaType: 'image'
      }
    })
    const photos = store.addPhotos(added)
    this.setData({
      photoIds: this.data.photoIds.concat(photos.map((item) => item.id))
    }, () => this.refreshPhotos())
  },

  removePhoto(event) {
    const { id } = event.currentTarget.dataset
    this.setData({
      photoIds: this.data.photoIds.filter((item) => item !== id)
    }, () => this.refreshPhotos())
  },

  save() {
    const body = (this.data.body || '').trim().slice(0, BODY_MAX)
    if (!body && !this.data.photoIds.length) {
      wx.showToast({ title: '先写一句，或放一张照片', icon: 'none' })
      return
    }
    if (this.data.saving) return
    this.setData({ saving: true })
    const dated = !!this.data.date
    const payload = {
      type: 'toyou',
      title: '想你',
      body,
      dated,
      happenedAt: dated ? dateStringToTs(this.data.date) : Date.now(),
      photoIds: this.data.photoIds,
      dateId: this.data.dateId || ''
    }
    let saved
    if (this.data.entryId) {
      saved = store.updateEntry(this.data.entryId, payload)
    } else {
      saved = store.addEntry(payload)
    }
    wx.setStorageSync('library_lane', 'toyou')
    wx.showToast({ title: '已放进想你', icon: 'success' })
    setTimeout(() => {
      if (this.data.entryId) {
        wx.navigateBack()
        return
      }
      wx.redirectTo({ url: `/pages/toyou-detail/toyou-detail?id=${saved.id}` })
    }, 280)
  }
})
