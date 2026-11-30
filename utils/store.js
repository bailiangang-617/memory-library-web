/**
 * 本地优先存储。接口按「以后可换成云开发」来收口：
 * - 照片/附件：用户目录 /photos、/files
 * - 元数据：wx.setStorage（photos / tags / memories / entries / profile）
 *
 * 第二期若上云开发：同一套方法改为写云数据库 + 云存储，
 * 页面只依赖本模块，不直接碰 storage / 文件系统。
 */
const {
  createPhoto,
  createTag,
  createMemory,
  createEntry,
  createQuietDate,
  emptyProfile,
  ENTRY_TYPE_LABEL,
  DATE_KIND_LABEL
} = require('./models')
const {
  formatMonthKey,
  formatMonthLabel,
  formatRange,
  formatDate,
  formatYear,
  excerpt,
  isLongBody,
  daysTogether,
  nextOccurrence,
  daysUntil,
  countdownLabel,
  elapsedLabel,
  toDateInput,
  parseDateOnly
} = require('./format')

const STORAGE_KEY = 'memory_library_v1'
const STATE_VERSION = 2
const PHOTO_DIR = `${wx.env.USER_DATA_PATH}/photos`
const FILE_DIR = `${wx.env.USER_DATA_PATH}/files`

const emptyState = () => ({
  version: STATE_VERSION,
  photos: [],
  tags: [],
  memories: [],
  entries: [],
  profile: emptyProfile()
})

let cache = emptyState()

function clone(data) {
  return JSON.parse(JSON.stringify(data))
}

function persist() {
  wx.setStorageSync(STORAGE_KEY, cache)
}

function ensureDir(dir) {
  const fs = wx.getFileSystemManager()
  try {
    fs.accessSync(dir)
  } catch (error) {
    fs.mkdirSync(dir, true)
  }
}

function ensureDirs() {
  ensureDir(PHOTO_DIR)
  ensureDir(FILE_DIR)
}

function unlinkQuiet(filePath) {
  if (!filePath) return
  const fs = wx.getFileSystemManager()
  try {
    fs.unlinkSync(filePath)
  } catch (error) {
    // 文件可能已被清理，忽略
  }
}

function saveCopy(tempFilePath, destDir, id) {
  ensureDir(destDir)
  const extMatch = /\.(\w+)$/.exec(tempFilePath)
  const ext = extMatch ? extMatch[1] : 'dat'
  const dest = `${destDir}/${id}.${ext}`
  const fs = wx.getFileSystemManager()
  fs.copyFileSync(tempFilePath, dest)
  return dest
}

function backfillEntries(photos, memories, existing) {
  if (existing && existing.length) return existing
  const inMemory = new Set()
  memories.forEach((memory) => {
    (memory.photoIds || []).forEach((id) => inMemory.add(id))
  })
  const byDay = {}
  photos.forEach((photo) => {
    if (inMemory.has(photo.id)) return
    const key = formatDate(photo.shotAt)
    if (!byDay[key]) byDay[key] = []
    byDay[key].push(photo)
  })
  return Object.keys(byDay)
    .sort()
    .map((key) => {
      const group = byDay[key]
      const times = group.map((item) => item.shotAt).filter(Boolean)
      const happenedAt = times.length ? Math.min.apply(null, times) : Date.now()
      return createEntry({
        type: group.some((item) => item.mediaType === 'video') && group.every((item) => item.mediaType === 'video')
          ? 'video'
          : 'photo',
        title: key === '时间未知' ? '记下的照片' : key,
        happenedAt,
        photoIds: group.map((item) => item.id)
      })
    })
}

function migrate(saved) {
  if (!saved) return emptyState()
  const photos = saved.photos || []
  const tags = saved.tags || []
  const memories = (saved.memories || []).map((memory) => ({
    ...memory,
    entryIds: Array.isArray(memory.entryIds) ? memory.entryIds : []
  }))
  const isV1 = !saved.version || saved.version === 1
  const entries = isV1
    ? backfillEntries(photos, memories, saved.entries)
    : (saved.entries || [])
  const profile = {
    togetherSince: saved.profile && saved.profile.togetherSince ? saved.profile.togetherSince : '',
    dates: saved.profile && Array.isArray(saved.profile.dates) ? saved.profile.dates : []
  }
  return {
    version: STATE_VERSION,
    photos,
    tags,
    memories,
    entries,
    profile
  }
}

function init() {
  ensureDirs()
  const saved = wx.getStorageSync(STORAGE_KEY)
  cache = migrate(saved && typeof saved === 'object' ? saved : null)
  if (!saved || saved.version !== STATE_VERSION) persist()
}

function getState() {
  return clone(cache)
}

function getPhoto(id) {
  return clone(cache.photos.find((item) => item.id === id) || null)
}

function getMemory(id) {
  return clone(cache.memories.find((item) => item.id === id) || null)
}

function getEntry(id) {
  return clone(cache.entries.find((item) => item.id === id) || null)
}

function getTag(id) {
  return clone(cache.tags.find((item) => item.id === id) || null)
}

function listTags(type) {
  const tags = type ? cache.tags.filter((item) => item.type === type) : cache.tags
  return clone(tags).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

function findOrCreateTag(type, name) {
  const normalized = String(name || '').trim()
  if (!normalized) return null
  let tag = cache.tags.find((item) => item.type === type && item.name === normalized)
  if (!tag) {
    tag = createTag(type, normalized)
    cache.tags.push(tag)
    persist()
  }
  return clone(tag)
}

function attachTags(photoIds, tagIds) {
  const idSet = new Set(tagIds)
  cache.photos.forEach((photo) => {
    if (!photoIds.includes(photo.id)) return
    idSet.forEach((tagId) => {
      if (!photo.tagIds.includes(tagId)) photo.tagIds.push(tagId)
    })
  })
  persist()
}

function replacePhotoTags(photoId, tagIds) {
  const photo = cache.photos.find((item) => item.id === photoId)
  if (!photo) return
  photo.tagIds = [...new Set(tagIds)]
  persist()
}

function updatePhoto(photoId, patch) {
  const photo = cache.photos.find((item) => item.id === photoId)
  if (!photo) return null
  if (patch.shotAt) photo.shotAt = patch.shotAt
  if (Object.prototype.hasOwnProperty.call(patch, 'location')) {
    photo.location = patch.location
  }
  persist()
  return clone(photo)
}

function savePhotoFile(tempFilePath, photoId) {
  return saveCopy(tempFilePath, PHOTO_DIR, photoId)
}

function saveUserFile(tempFilePath, fileId) {
  return saveCopy(tempFilePath, FILE_DIR, fileId)
}

function addPhotos(entries) {
  const photos = entries.map((entry) => createPhoto(entry))
  cache.photos = photos.concat(cache.photos)
  persist()
  return clone(photos)
}

function deletePhotos(photoIds) {
  const idSet = new Set(photoIds)
  cache.photos.forEach((photo) => {
    if (!idSet.has(photo.id)) return
    unlinkQuiet(photo.filePath)
  })
  cache.photos = cache.photos.filter((photo) => !idSet.has(photo.id))
  cache.memories.forEach((memory) => {
    memory.photoIds = memory.photoIds.filter((id) => !idSet.has(id))
    if (idSet.has(memory.coverPhotoId)) {
      memory.coverPhotoId = memory.photoIds[0] || null
    }
  })
  cache.entries.forEach((entry) => {
    entry.photoIds = (entry.photoIds || []).filter((id) => !idSet.has(id))
  })
  persist()
}

function addMemory(partial) {
  const memory = createMemory(partial)
  if (!memory.coverPhotoId && memory.photoIds[0]) {
    memory.coverPhotoId = memory.photoIds[0]
  }
  cache.memories.unshift(memory)
  syncPhotoMemories(memory.id, memory.photoIds, [])
  persist()
  return clone(memory)
}

function updateMemory(memoryId, partial) {
  const memory = cache.memories.find((item) => item.id === memoryId)
  if (!memory) return null
  const previousIds = memory.photoIds.slice()
  if (partial.title != null) memory.title = String(partial.title).trim() || '未命名回忆集'
  if (partial.description != null) memory.description = String(partial.description).trim()
  if (partial.photoIds) memory.photoIds = partial.photoIds.slice()
  if (partial.entryIds) memory.entryIds = partial.entryIds.slice()
  if (Object.prototype.hasOwnProperty.call(partial, 'coverPhotoId')) {
    memory.coverPhotoId = partial.coverPhotoId
  }
  if (!memory.coverPhotoId && memory.photoIds[0]) {
    memory.coverPhotoId = memory.photoIds[0]
  }
  memory.updatedAt = Date.now()
  syncPhotoMemories(memory.id, memory.photoIds, previousIds)
  persist()
  return clone(memory)
}

function deleteMemory(memoryId) {
  cache.memories = cache.memories.filter((item) => item.id !== memoryId)
  cache.photos.forEach((photo) => {
    photo.memoryIds = photo.memoryIds.filter((id) => id !== memoryId)
  })
  persist()
}

function syncPhotoMemories(memoryId, nextIds, prevIds) {
  const nextSet = new Set(nextIds)
  const prevSet = new Set(prevIds)
  cache.photos.forEach((photo) => {
    if (nextSet.has(photo.id) && !photo.memoryIds.includes(memoryId)) {
      photo.memoryIds.push(memoryId)
    }
    if (prevSet.has(photo.id) && !nextSet.has(photo.id)) {
      photo.memoryIds = photo.memoryIds.filter((id) => id !== memoryId)
    }
  })
}

function addPhotosToMemory(memoryId, photoIds) {
  const memory = cache.memories.find((item) => item.id === memoryId)
  if (!memory) return null
  const merged = memory.photoIds.slice()
  photoIds.forEach((id) => {
    if (!merged.includes(id)) merged.push(id)
  })
  return updateMemory(memoryId, { photoIds: merged })
}

function addEntriesToMemory(memoryId, entryIds) {
  const memory = cache.memories.find((item) => item.id === memoryId)
  if (!memory) return null
  const merged = (memory.entryIds || []).slice()
  entryIds.forEach((id) => {
    if (!merged.includes(id)) merged.push(id)
  })
  return updateMemory(memoryId, { entryIds: merged })
}

function addEntry(partial) {
  const entry = createEntry(partial)
  cache.entries.unshift(entry)
  persist()
  return clone(entry)
}

function updateEntry(entryId, partial) {
  const entry = cache.entries.find((item) => item.id === entryId)
  if (!entry) return null
  if (partial.type && ENTRY_TYPE_LABEL[partial.type]) entry.type = partial.type
  if (partial.title != null) entry.title = String(partial.title).trim()
  if (partial.body != null) entry.body = String(partial.body).trim()
  if (Object.prototype.hasOwnProperty.call(partial, 'dated')) entry.dated = !!partial.dated
  if (partial.happenedAt) entry.happenedAt = partial.happenedAt
  if (partial.photoIds) entry.photoIds = partial.photoIds.slice()
  if (Object.prototype.hasOwnProperty.call(partial, 'filePath')) entry.filePath = partial.filePath || ''
  if (Object.prototype.hasOwnProperty.call(partial, 'fileName')) entry.fileName = partial.fileName || ''
  if (Object.prototype.hasOwnProperty.call(partial, 'mime')) entry.mime = partial.mime || ''
  if (Object.prototype.hasOwnProperty.call(partial, 'dateId')) entry.dateId = String(partial.dateId || '').trim()
  entry.updatedAt = Date.now()
  persist()
  return clone(entry)
}

function deleteEntry(entryId) {
  const entry = cache.entries.find((item) => item.id === entryId)
  if (entry) unlinkQuiet(entry.filePath)
  cache.entries = cache.entries.filter((item) => item.id !== entryId)
  cache.memories.forEach((memory) => {
    memory.entryIds = (memory.entryIds || []).filter((id) => id !== entryId)
  })
  persist()
}

function decoratePhoto(photo) {
  const tags = photo.tagIds
    .map((id) => cache.tags.find((tag) => tag.id === id))
    .filter(Boolean)
  return {
    ...clone(photo),
    tags,
    people: tags.filter((tag) => tag.type === 'people'),
    places: tags.filter((tag) => tag.type === 'place'),
    contents: tags.filter((tag) => tag.type === 'content'),
    customs: tags.filter((tag) => tag.type === 'custom'),
    locationName: photo.location && photo.location.name ? photo.location.name : '',
    inMemory: photo.memoryIds.length > 0
  }
}

function isDated(item) {
  return item.dated !== false
}

function quietById(id) {
  if (!id) return null
  return dateCandidates().find((item) => item.id === id) || null
}

function decorateEntry(entry) {
  const photos = (entry.photoIds || [])
    .map((id) => cache.photos.find((photo) => photo.id === id))
    .filter(Boolean)
    .map(decoratePhoto)
  const cover = photos.find((photo) => photo.filePath) || null
  const dated = isDated(entry)
  const quiet = quietById(entry.dateId)
  return {
    ...clone(entry),
    dated,
    photos,
    cover,
    photoCount: photos.length,
    typeLabel: ENTRY_TYPE_LABEL[entry.type] || '故事',
    timeLabel: dated ? formatDate(entry.happenedAt) : '还没标日子',
    dateId: entry.dateId || '',
    dateTitle: quiet ? quiet.title : '',
    excerpt: excerpt(entry.body, entry.type === 'toyou' ? 120 : 80),
    bodyLong: isLongBody(entry.body),
    monthKey: dated ? formatMonthKey(entry.happenedAt) : 'undated',
    monthLabel: dated ? formatMonthLabel(entry.happenedAt) : '还没标日子'
  }
}

function decorateMemory(memory) {
  const photos = memory.photoIds
    .map((id) => cache.photos.find((photo) => photo.id === id))
    .filter(Boolean)
    .map(decoratePhoto)
  const entries = (memory.entryIds || [])
    .map((id) => cache.entries.find((entry) => entry.id === id))
    .filter(Boolean)
    .map(decorateEntry)
  const cover = photos.find((photo) => photo.id === memory.coverPhotoId) || photos[0] || null
  const times = photos
    .map((photo) => photo.shotAt)
    .concat(entries.map((entry) => entry.happenedAt))
    .filter(Boolean)
  const startAt = times.length ? Math.min.apply(null, times) : memory.createdAt
  const endAt = times.length ? Math.max.apply(null, times) : memory.createdAt
  return {
    ...clone(memory),
    photos,
    entries,
    cover,
    photoCount: photos.length,
    entryCount: entries.length,
    rangeLabel: formatRange(startAt, endAt),
    startAt,
    endAt
  }
}

function matchesFilter(photo, filter) {
  if (!filter) return true
  if (filter.monthKey && formatMonthKey(photo.shotAt) !== filter.monthKey) return false
  if (filter.tagId && !photo.tagIds.includes(filter.tagId)) return false
  if (filter.inMemory === 'yes' && photo.memoryIds.length === 0) return false
  if (filter.inMemory === 'no' && photo.memoryIds.length > 0) return false
  if (filter.keyword) {
    const keyword = filter.keyword.trim().toLowerCase()
    const tags = photo.tagIds
      .map((id) => cache.tags.find((tag) => tag.id === id))
      .filter(Boolean)
      .map((tag) => tag.name)
    const locationName = photo.location && photo.location.name ? photo.location.name : ''
    const haystack = tags.concat(locationName).join(' ').toLowerCase()
    if (!haystack.includes(keyword)) return false
  }
  return true
}

function listPhotos(filter) {
  return cache.photos
    .filter((photo) => matchesFilter(photo, filter))
    .sort((a, b) => (b.shotAt || 0) - (a.shotAt || 0))
    .map(decoratePhoto)
}

function groupPhotosByMonth(photos) {
  const groups = []
  const index = {}
  photos.forEach((photo) => {
    const key = formatMonthKey(photo.shotAt)
    if (!index[key]) {
      index[key] = {
        key,
        label: formatMonthLabel(photo.shotAt),
        photos: []
      }
      groups.push(index[key])
    }
    index[key].photos.push(photo)
  })
  return groups
}

function listMemories() {
  return cache.memories.map((memory) => decorateMemory(memory))
}

function listEntries(filter) {
  const type = filter && filter.type
  return cache.entries
    .filter((entry) => {
      if (type === 'toyou') return entry.type === 'toyou'
      if (entry.type === 'toyou') return false
      if (!type || type === 'all') return true
      if (type === 'words') return entry.type === 'chat' || entry.type === 'letter' || entry.type === 'note'
      if (type === 'photo') return entry.type === 'photo' || entry.type === 'video'
      return entry.type === type
    })
    .sort((a, b) => (b.happenedAt || 0) - (a.happenedAt || 0))
    .map(decorateEntry)
}

function toTimelineItemFromEntry(entry) {
  const decorated = decorateEntry(entry)
  return {
    id: `entry:${decorated.id}`,
    source: 'entry',
    sourceId: decorated.id,
    type: decorated.type,
    typeLabel: decorated.typeLabel,
    title: decorated.title || decorated.typeLabel,
    excerpt: decorated.excerpt,
    dated: decorated.dated !== false,
    happenedAt: decorated.happenedAt,
    timeLabel: decorated.timeLabel,
    monthKey: decorated.monthKey,
    monthLabel: decorated.monthLabel,
    coverPath: decorated.cover && decorated.cover.filePath ? decorated.cover.filePath : '',
    photoPaths: decorated.photos.slice(0, 3).map((photo) => photo.filePath).filter(Boolean),
    mediaCount: decorated.photoCount,
    dateTitle: decorated.dateTitle || '',
    body: decorated.body || ''
  }
}

function toTimelineItemFromMemory(memory) {
  const decorated = decorateMemory(memory)
  const happenedAt = decorated.endAt || decorated.createdAt
  return {
    id: `memory:${decorated.id}`,
    source: 'memory',
    sourceId: decorated.id,
    type: 'memory',
    typeLabel: ENTRY_TYPE_LABEL.memory,
    title: decorated.title,
    excerpt: excerpt(decorated.description, 80),
    dated: true,
    happenedAt,
    timeLabel: decorated.rangeLabel || formatDate(happenedAt),
    monthKey: formatMonthKey(happenedAt),
    monthLabel: formatMonthLabel(happenedAt),
    coverPath: decorated.cover && decorated.cover.filePath ? decorated.cover.filePath : '',
    mediaCount: decorated.photoCount
  }
}

function listTimeline(filter) {
  const type = filter && filter.type
  const items = cache.entries
    .map(toTimelineItemFromEntry)
    .concat(cache.memories.map(toTimelineItemFromMemory))
    .filter((item) => {
      if (type === 'toyou') return item.type === 'toyou'
      if (item.type === 'toyou') return false
      if (!type || type === 'all') return true
      if (type === 'words') return item.type === 'chat' || item.type === 'letter' || item.type === 'note'
      if (type === 'photo') return item.type === 'photo' || item.type === 'video'
      if (type === 'undated') return item.dated === false
      return item.type === type
    })
    .sort((a, b) => {
      if (a.dated === false && b.dated !== false) return -1
      if (a.dated !== false && b.dated === false) return 1
      return (b.happenedAt || 0) - (a.happenedAt || 0)
    })
  return items
}

function groupTimelineByMonth(items) {
  const groups = []
  const index = {}
  items.forEach((item) => {
    const key = item.monthKey || 'unknown'
    if (!index[key]) {
      index[key] = {
        key,
        label: item.monthLabel || '时间未知',
        items: []
      }
      groups.push(index[key])
    }
    index[key].items.push(item)
  })
  return groups
}

function listToyous() {
  return cache.entries
    .filter((entry) => entry.type === 'toyou')
    .sort((a, b) => {
      if (a.dated === false && b.dated !== false) return -1
      if (a.dated !== false && b.dated === false) return 1
      return (b.happenedAt || 0) - (a.happenedAt || 0)
    })
    .map(decorateEntry)
}

function getStats() {
  const stories = cache.entries.filter((item) => item.type !== 'toyou')
  return {
    photoCount: cache.photos.length,
    memoryCount: cache.memories.length,
    tagCount: cache.tags.length,
    entryCount: stories.length,
    toyouCount: cache.entries.length - stories.length,
    dateCount: (cache.profile.dates || []).length + (cache.profile.togetherSince ? 1 : 0),
    letterCount: stories.filter((item) => item.type === 'letter').length,
    chatCount: stories.filter((item) => item.type === 'chat').length
  }
}

function getProfile() {
  return clone(cache.profile)
}

function updateProfile(partial) {
  if (partial.togetherSince != null) {
    cache.profile.togetherSince = String(partial.togetherSince || '').trim()
  }
  if (partial.dates) cache.profile.dates = partial.dates.slice()
  persist()
  return clone(cache.profile)
}

function addQuietDate(partial) {
  const item = createQuietDate(partial)
  cache.profile.dates.push(item)
  persist()
  return clone(item)
}

function updateQuietDate(dateId, partial) {
  const item = cache.profile.dates.find((row) => row.id === dateId)
  if (!item) return null
  if (partial.title != null) item.title = String(partial.title).trim() || item.title
  if (partial.date != null) item.date = String(partial.date).trim()
  if (partial.kind) item.kind = partial.kind
  if (partial.yearly != null) item.yearly = !!partial.yearly
  persist()
  return clone(item)
}

function deleteQuietDate(dateId) {
  cache.profile.dates = cache.profile.dates.filter((item) => item.id !== dateId)
  persist()
}

function dateCandidates() {
  const rows = cache.profile.dates.slice()
  const since = cache.profile.togetherSince
  if (since && !rows.some((item) => item.kind === 'anniversary' && String(item.date || '').slice(5) === since.slice(5) && item.yearly)) {
    rows.push({
      id: 'together',
      title: '在一起纪念日',
      date: since,
      kind: 'anniversary',
      yearly: true
    })
  }
  return rows
}

function decorateQuietDate(item, occurrence) {
  const origin = parseDateOnly(item.date)
  const sinceDays = origin ? daysTogether(item.date) : null
  const daysLeft = occurrence ? daysUntil(occurrence) : null
  const upcoming = daysLeft != null && daysLeft >= 0
  let countdown = ''
  let hint = ''
  if (item.yearly && upcoming) {
    countdown = countdownLabel(daysLeft)
    hint = sinceDays ? elapsedLabel(sinceDays) : '每年这一天'
  } else if (upcoming) {
    countdown = countdownLabel(daysLeft)
    hint = DATE_KIND_LABEL[item.kind] || '日子'
  } else if (sinceDays != null) {
    countdown = elapsedLabel(sinceDays)
    hint = '从那天起'
  }
  return {
    ...clone(item),
    kindLabel: DATE_KIND_LABEL[item.kind] || '日子',
    occurrence: occurrence ? occurrence.getTime() : 0,
    dateLabel: origin ? formatDate(origin) : (item.date || ''),
    nextLabel: occurrence ? formatDate(occurrence) : '',
    daysLeft,
    sinceDays,
    countdown,
    hint,
    yearlyLabel: item.yearly ? '每年' : '一次',
    virtual: item.id === 'together'
  }
}

function getUpcomingDate() {
  const now = new Date()
  const upcoming = dateCandidates()
    .map((item) => {
      const occurrence = nextOccurrence(item.date, item.yearly, now)
      if (!occurrence) return null
      return decorateQuietDate(item, occurrence)
    })
    .filter(Boolean)
    .sort((a, b) => a.occurrence - b.occurrence)
  return upcoming[0] || null
}

function listQuietDates() {
  const now = new Date()
  return dateCandidates()
    .map((item) => {
      const occurrence = nextOccurrence(item.date, item.yearly, now) || parseDateOnly(item.date)
      if (!occurrence) {
        return decorateQuietDate(item, null)
      }
      return decorateQuietDate(item, occurrence)
    })
    .sort((a, b) => {
      const au = a.daysLeft == null || a.daysLeft < 0
      const bu = b.daysLeft == null || b.daysLeft < 0
      if (au !== bu) return au ? 1 : -1
      if (!au && !bu) return (a.daysLeft || 0) - (b.daysLeft || 0)
      return (b.sinceDays || 0) - (a.sinceDays || 0)
    })
}

function getDateBoard() {
  const togetherDays = daysTogether(cache.profile.togetherSince)
  const dates = listQuietDates()
  return {
    togetherSince: cache.profile.togetherSince || '',
    togetherDays,
    togetherLabel: togetherDays != null ? elapsedLabel(togetherDays) : '',
    dates,
    dateCount: dates.length
  }
}

function inYear(ts, year) {
  return formatYear(ts) === year
}

function listYearbookYears() {
  const years = {}
  cache.photos.forEach((photo) => {
    const year = formatYear(photo.shotAt)
    if (year) years[year] = true
  })
  cache.entries.forEach((entry) => {
    if (entry.type === 'toyou') return
    const year = formatYear(entry.happenedAt)
    if (year) years[year] = true
  })
  cache.memories.forEach((memory) => {
    const decorated = decorateMemory(memory)
    const year = formatYear(decorated.endAt)
    if (year) years[year] = true
  })
  const list = Object.keys(years).map(Number).sort((a, b) => b - a)
  if (!list.length) list.push(new Date().getFullYear())
  return list
}

function getYearbook(year) {
  const target = Number(year) || new Date().getFullYear()
  const photos = cache.photos.filter((photo) => inYear(photo.shotAt, target)).map(decoratePhoto)
  const entries = cache.entries
    .filter((entry) => entry.type !== 'toyou' && inYear(entry.happenedAt, target))
    .sort((a, b) => (a.happenedAt || 0) - (b.happenedAt || 0))
    .map(decorateEntry)
  const memories = cache.memories
    .map(decorateMemory)
    .filter((memory) => inYear(memory.endAt, target) || inYear(memory.startAt, target))
  const monthsMap = {}
  function ensureMonth(ts) {
    const key = formatMonthKey(ts)
    if (!monthsMap[key]) {
      monthsMap[key] = {
        key,
        label: formatMonthLabel(ts),
        photoCount: 0,
        coverPath: '',
        stories: []
      }
    }
    return monthsMap[key]
  }
  photos.forEach((photo) => {
    const month = ensureMonth(photo.shotAt)
    month.photoCount += 1
    if (!month.coverPath && photo.filePath) month.coverPath = photo.filePath
  })
  entries.forEach((entry) => {
    const month = ensureMonth(entry.happenedAt)
    if (!month.coverPath && entry.cover && entry.cover.filePath) month.coverPath = entry.cover.filePath
    month.stories.push({
      id: entry.id,
      type: entry.type,
      typeLabel: entry.typeLabel,
      title: entry.title || entry.typeLabel,
      excerpt: entry.excerpt,
      coverPath: entry.cover && entry.cover.filePath ? entry.cover.filePath : ''
    })
  })
  memories.forEach((memory) => {
    const month = ensureMonth(memory.endAt)
    if (!month.coverPath && memory.cover && memory.cover.filePath) {
      month.coverPath = memory.cover.filePath
    }
    month.stories.push({
      id: memory.id,
      type: 'memory',
      typeLabel: ENTRY_TYPE_LABEL.memory,
      title: memory.title,
      excerpt: excerpt(memory.description, 80),
      coverPath: memory.cover && memory.cover.filePath ? memory.cover.filePath : ''
    })
  })
  const months = Object.keys(monthsMap)
    .sort()
    .map((key) => monthsMap[key])
  const coverPhoto = photos.find((photo) => photo.filePath)
    || (memories.find((memory) => memory.cover && memory.cover.filePath) || {}).cover
    || (entries.find((entry) => entry.cover && entry.cover.filePath) || {}).cover
  const letters = entries.filter((entry) => entry.type === 'letter')
  const chats = entries.filter((entry) => entry.type === 'chat')
  const notes = entries.filter((entry) => entry.type === 'note')
  const opening = (notes[0] && notes[0].body)
    || (letters[0] && letters[0].body)
    || (memories[0] && memories[0].description)
    || ''
  return {
    year: target,
    yearLabel: `${target}年`,
    coverPath: coverPhoto && coverPhoto.filePath ? coverPhoto.filePath : '',
    opening: excerpt(opening, 120),
    months,
    letters,
    chats,
    notes,
    memories,
    stats: {
      photoCount: photos.length,
      entryCount: entries.length,
      chatCount: chats.length,
      letterCount: letters.length,
      noteCount: notes.length,
      memoryCount: memories.length,
      monthCount: months.length
    }
  }
}

function getCover() {
  const stats = getStats()
  const togetherDays = daysTogether(cache.profile.togetherSince)
  const latest = listTimeline()[0] || null
  const years = listYearbookYears()
  const year = years[0]
  const book = getYearbook(year)
  const hasBook = book.stats.photoCount + book.stats.entryCount + book.stats.memoryCount > 0
  return {
    togetherSince: cache.profile.togetherSince,
    togetherDays,
    togetherLabel: togetherDays != null ? `在一起 ${togetherDays} 天` : '',
    nextDate: getUpcomingDate(),
    latest,
    latestTovou: listToyous()[0] || null,
    yearbook: hasBook
      ? {
          year: book.year,
          yearLabel: book.yearLabel,
          coverPath: book.coverPath,
          photoCount: book.stats.photoCount,
          letterCount: book.stats.letterCount,
          memoryCount: book.stats.memoryCount,
          chatCount: book.stats.chatCount
        }
      : null,
    stats
  }
}

function clearAll() {
  cache.photos.forEach((photo) => unlinkQuiet(photo.filePath))
  cache.entries.forEach((entry) => unlinkQuiet(entry.filePath))
  cache = emptyState()
  persist()
}

function importAppExport(payload) {
  const { parseExportPayload } = require('../shared/contract')
  const data = parseExportPayload(payload)
  let created = 0
  data.memories.forEach((item) => {
    const exists = cache.memories.some((memory) => memory.id === item.id || memory.title === item.title)
    if (exists) return
    const photoIds = (item.photos || []).map((photo) => {
      const existing = cache.photos.find((row) => row.id === photo.assetId)
      if (existing) return existing.id
      const createdPhoto = createPhoto({
        id: photo.assetId,
        filePath: '',
        importedAt: Date.now(),
        shotAt: photo.shotAt,
        location: photo.location,
        tagIds: []
      })
      cache.photos.unshift(createdPhoto)
      if (photo.location && photo.location.name) {
        const tag = findOrCreateTag('place', photo.location.name)
        if (tag && !createdPhoto.tagIds.includes(tag.id)) createdPhoto.tagIds.push(tag.id)
      }
      return createdPhoto.id
    })
    cache.memories.unshift(createMemory({
      id: item.id,
      title: item.title,
      description: item.description,
      coverPhotoId: item.coverAssetId || photoIds[0] || null,
      photoIds
    }))
    created += 1
  })
  if (Array.isArray(data.entries)) {
    data.entries.forEach((item) => {
      const exists = cache.entries.some((entry) => entry.id === item.id && entry.title === item.title)
      if (exists) return
      cache.entries.unshift(createEntry(item))
      created += 1
    })
  }
  persist()
  return { memoryCount: created, total: (data.memories || []).length + (data.entries || []).length }
}

function listMonthOptions() {
  const map = {}
  cache.photos.forEach((photo) => {
    const key = formatMonthKey(photo.shotAt)
    map[key] = formatMonthLabel(photo.shotAt)
  })
  cache.entries.forEach((entry) => {
    const key = formatMonthKey(entry.happenedAt)
    map[key] = formatMonthLabel(entry.happenedAt)
  })
  return Object.keys(map)
    .sort()
    .reverse()
    .map((key) => ({ key, label: map[key] }))
}

module.exports = {
  init,
  getState,
  getPhoto,
  getMemory,
  getEntry,
  getTag,
  listTags,
  findOrCreateTag,
  attachTags,
  replacePhotoTags,
  updatePhoto,
  savePhotoFile,
  saveUserFile,
  addPhotos,
  deletePhotos,
  addMemory,
  updateMemory,
  deleteMemory,
  addPhotosToMemory,
  addEntriesToMemory,
  addEntry,
  updateEntry,
  deleteEntry,
  listPhotos,
  groupPhotosByMonth,
  listMemories,
  listEntries,
  listToyous,
  listTimeline,
  groupTimelineByMonth,
  decoratePhoto,
  decorateMemory,
  decorateEntry,
  getStats,
  getProfile,
  updateProfile,
  addQuietDate,
  updateQuietDate,
  deleteQuietDate,
  getUpcomingDate,
  listQuietDates,
  getDateBoard,
  listYearbookYears,
  getYearbook,
  getCover,
  clearAll,
  listMonthOptions,
  importAppExport,
  toDateInput
}
