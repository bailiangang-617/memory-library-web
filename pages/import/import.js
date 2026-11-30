const store = require('../../utils/store')
const { createId } = require('../../utils/id')
const { readExifFromFile } = require('../../utils/exif')

const MAX_COUNT = 20

Page({
  data: {
    maxCount: MAX_COUNT,
    lastPhotos: [],
    lastCount: 0,
    lastEntryId: '',
    importHint: ''
  },

  goWrite(event) {
    const type = event.currentTarget.dataset.type
    wx.navigateTo({ url: `/pages/entry-edit/entry-edit?type=${type}` })
  },

  goChatHelp() {
    wx.navigateTo({ url: '/pages/chat-help/chat-help' })
  },

  choosePhotos() {
    wx.chooseMedia({
      count: MAX_COUNT,
      mediaType: ['image', 'video'],
      sourceType: ['album'],
      sizeType: ['compressed'],
      success: (res) => {
        this.importFiles(res.tempFiles || [])
      }
    })
  },

  importFromApp() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json', 'txt', 'html', 'htm'],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0]
        if (!file) return
        const fs = wx.getFileSystemManager()
        fs.readFile({
          filePath: file.path,
          encoding: 'utf8',
          success: (readRes) => {
            this.handleTextImport(file.name || '', readRes.data)
          },
          fail: () => wx.showToast({ title: '读取文件失败', icon: 'none' })
        })
      }
    })
  },

  handleTextImport(name, raw) {
    const text = String(raw || '').trim()
    if (!text) {
      wx.showToast({ title: '文件是空的', icon: 'none' })
      return
    }
    try {
      const result = store.importAppExport(text)
      this.setData({
        importHint: result.memoryCount
          ? `已从文件导入 ${result.memoryCount} 条`
          : '这些内容已经在库里了'
      })
      wx.showToast({ title: this.data.importHint, icon: 'none' })
    } catch (error) {
      const entry = store.addEntry({
        type: 'chat',
        title: name.replace(/\.\w+$/, '') || '聊天摘录',
        body: text,
        dated: false,
        happenedAt: Date.now()
      })
      this.setData({
        importHint: '已收下这段对话，可去补一个名字和日子',
        lastEntryId: entry.id
      })
      wx.navigateTo({ url: `/pages/entry-edit/entry-edit?id=${entry.id}` })
    }
  },

  async importFiles(files) {
    if (!files.length) return
    wx.showLoading({ title: '正在导入', mask: true })
    const entries = []
    const exifTimes = []
    try {
      for (const file of files) {
        const id = createId('p')
        const filePath = store.savePhotoFile(file.tempFilePath, id)
        const isVideo = (file.fileType || file.type || '') === 'video'
        const info = isVideo ? { width: file.width || 0, height: file.height || 0 } : await this.readImageInfo(filePath)
        const exif = isVideo ? {} : await readExifFromFile(filePath)
        if (exif.shotAt) exifTimes.push(exif.shotAt)
        const location = this.buildLocation(exif)
        entries.push({
          id,
          filePath,
          importedAt: Date.now(),
          shotAt: exif.shotAt || Date.now(),
          location,
          width: info.width || file.width || 0,
          height: info.height || file.height || 0,
          size: file.size || 0,
          mediaType: isVideo ? 'video' : 'image'
        })
      }
      const photos = store.addPhotos(entries)
      const dated = exifTimes.length > 0
      const allVideo = photos.length && photos.every((item) => item.mediaType === 'video')
      const story = store.addEntry({
        type: allVideo ? 'video' : 'photo',
        title: '',
        dated,
        happenedAt: dated ? Math.min.apply(null, exifTimes) : Date.now(),
        photoIds: photos.map((item) => item.id)
      })
      this.setData({
        lastPhotos: photos,
        lastCount: photos.length,
        lastEntryId: story.id
      })
      wx.hideLoading()
      wx.navigateTo({ url: `/pages/entry-edit/entry-edit?id=${story.id}` })
    } catch (error) {
      wx.hideLoading()
      wx.showToast({ title: '导入失败，请重试', icon: 'none' })
    }
  },

  readImageInfo(src) {
    return new Promise((resolve) => {
      wx.getImageInfo({
        src,
        success: resolve,
        fail: () => resolve({ width: 0, height: 0 })
      })
    })
  },

  buildLocation(exif) {
    if (!exif || exif.latitude == null || exif.longitude == null) return null
    if (!exif.latitude && !exif.longitude) return null
    return {
      name: '',
      latitude: exif.latitude,
      longitude: exif.longitude
    }
  },

  continueImport() {
    this.choosePhotos()
  },

  goNameStory() {
    if (!this.data.lastEntryId) return
    wx.navigateTo({ url: `/pages/entry-edit/entry-edit?id=${this.data.lastEntryId}` })
  },

  goTag() {
    const ids = this.data.lastPhotos.map((item) => item.id).join(',')
    wx.navigateTo({ url: `/pages/tag-edit/tag-edit?ids=${ids}` })
  },

  goMemory() {
    const photos = this.data.lastPhotos.map((item) => item.id).join(',')
    const entry = this.data.lastEntryId ? `&entryIds=${this.data.lastEntryId}` : ''
    wx.navigateTo({ url: `/pages/memory-edit/memory-edit?photoIds=${photos}${entry}` })
  },

  goLibrary() {
    wx.switchTab({ url: '/pages/library/library' })
  },

  goLastEntry() {
    if (!this.data.lastEntryId) {
      this.goLibrary()
      return
    }
    wx.navigateTo({ url: `/pages/entry-detail/entry-detail?id=${this.data.lastEntryId}` })
  }
})
