const THUMB_NAME = "__thumb"
const CLIP_NAME = "__clip" // 放映专用的小视频（由 _tools/make-clips.js 生成），和原视频存在同一个 files 里

const Cloud = {
  on() {
    const cfg = window.CLOUD || {}
    return !!(cfg.enabled && cfg.functionUrl)
  },

  key() {
    const stored = String(sessionStorage.getItem("om_key") || sessionStorage.getItem("om_ok") || "").trim().toLowerCase()
    if (stored === "hzq" || stored === "heziqing") return stored
    return ""
  },

  async call(action, payload) {
    const open = action === "list" || action === "visit"
    const key = this.key()
    if (!open && key !== "heziqing") {
      throw new Error("这本册子只能看")
    }
    const sendKey = key || "hzq"
    const send = async (key) => {
      const res = await fetch(window.CLOUD.functionUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Moments-Key": key
        },
        body: JSON.stringify({ action, key, ...payload }),
        keepalive: action === "visit"
      })
      const text = await res.text()
      let data = {}
      try {
        data = text ? JSON.parse(text) : {}
      } catch (error) {
        data = { error: text }
      }
      if (data.result && typeof data.result === "object") data = data.result
      return { res, data }
    }
    let pack
    try {
      pack = await send(sendKey)
      if (sendKey === "hzq" && action === "list" && (!pack.res.ok || pack.data.ok === false)) {
        pack = await send("heziqing")
      }
    } catch (error) {
      throw new Error("连不上云端，请换浏览器重试")
    }
    const { res, data } = pack
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `云端请求失败 ${res.status}`)
    }
    return data
  },

  async uploadDirect(file, upload) {
    const headers = {
      "Content-Type": file.mime || "application/octet-stream"
    }
    if (upload.authorization) headers.Authorization = upload.authorization
    if (upload.token) headers["x-cos-security-token"] = upload.token
    if (upload.cosFileId) headers["x-cos-meta-fileid"] = upload.cosFileId
    const res = await fetch(upload.uploadUrl, {
      method: "PUT",
      headers,
      body: file.blob
    })
    if (!res.ok) throw new Error(`直传失败 ${res.status}`)
  },

  async blobToChunks(blob) {
    const buffer = await blob.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    const size = 4500
    const chunks = []
    for (let i = 0; i < bytes.length; i += size) {
      const slice = bytes.subarray(i, i + size)
      let binary = ""
      for (let j = 0; j < slice.length; j += 1) binary += String.fromCharCode(slice[j])
      chunks.push(btoa(binary))
    }
    return chunks
  },

  async uploadChunked(file) {
    if (file.blob.size > 80 * 1024) {
      throw new Error("文件太大，直传失败后不能再走小片上传。请换一张压缩过的照片，或稍后再试")
    }
    const chunks = await this.blobToChunks(file.blob)
    const fileIDs = []
    for (let index = 0; index < chunks.length; index += 1) {
      const part = await this.call("uploadChunk", {
        uploadId: file.id,
        index,
        total: chunks.length,
        data: chunks[index]
      })
      fileIDs.push(part.fileID)
    }
    const done = await this.call("finishUpload", {
      fileIDs,
      name: file.name,
      mime: file.mime
    })
    return {
      id: file.id,
      name: file.name,
      mime: file.mime,
      fileID: done.fileID,
      url: done.url || ""
    }
  },

  async uploadBlob(file) {
    try {
      const prepared = await this.call("prepareUpload", {
        file: { id: file.id, name: file.name, mime: file.mime }
      })
      const upload = prepared.upload || {}
      if (!upload.uploadUrl) throw new Error("没有拿到直传地址")
      await this.uploadDirect(file, upload)
      return {
        id: file.id,
        name: file.name,
        mime: file.mime,
        fileID: upload.fileID,
        url: upload.url || ""
      }
    } catch (error) {
      if (file.blob && file.blob.size <= 80 * 1024) return this.uploadChunked(file)
      throw error
    }
  },

  async packFiles(files) {
    const out = []
    for (const file of files || []) {
      if (file.url && !file.blob) {
        out.push({
          id: file.id,
          name: file.name,
          mime: file.mime,
          url: file.url,
          fileID: file.fileID || ""
        })
        if (file.thumbFileID) out.push(this.thumbRecord(file))
        if (file.clipFileID) out.push(this.clipRecord(file))
        continue
      }
      if (!file.blob) continue
      out.push(await this.uploadBlob(file))
      if (file.thumbBlob) {
        // 缩略图传不上去也不影响原图，页面会自动退回原图
        try {
          out.push(await this.uploadBlob({
            id: `${file.id}_t`,
            name: THUMB_NAME,
            mime: "image/jpeg",
            blob: file.thumbBlob
          }))
        } catch (error) {
          // ignore
        }
      }
    }
    return out
  },

  thumbRecord(file) {
    return {
      id: `${file.id}_t`,
      name: THUMB_NAME,
      mime: "image/jpeg",
      fileID: file.thumbFileID,
      url: file.thumbUrl || ""
    }
  },

  clipRecord(file) {
    return {
      id: `${file.id}_c`,
      name: CLIP_NAME,
      mime: "video/mp4",
      fileID: file.clipFileID,
      url: file.clipUrl || ""
    }
  },

  // 缩略图、放映小视频和原文件存在同一个 files 里，读出来时合并回原文件上
  foldThumbs(files) {
    const thumbs = new Map()
    const clips = new Map()
    const rest = []
    for (const file of files || []) {
      if (file && file.name === THUMB_NAME) thumbs.set(String(file.id).replace(/_t$/, ""), file)
      else if (file && file.name === CLIP_NAME) clips.set(String(file.id).replace(/_c$/, ""), file)
      else rest.push(file)
    }
    if (!thumbs.size && !clips.size) return rest
    return rest.map((file) => {
      const thumb = thumbs.get(file.id)
      const clip = clips.get(file.id)
      if (!thumb && !clip) return file
      const out = { ...file }
      if (thumb) Object.assign(out, { thumbFileID: thumb.fileID || "", thumbUrl: thumb.url || "" })
      if (clip) Object.assign(out, { clipFileID: clip.fileID || "", clipUrl: clip.url || "" })
      return out
    })
  },

  fromRecord(row) {
    const happenedAt = Number(row.happenedAt || 0)
    const createdAt = Number(row.createdAt || row.createdAtClient || 0) || happenedAt
    return {
      id: row.clientId || row.id || row._id,
      objectId: row.objectId || row._id,
      type: row.type,
      title: row.title,
      body: row.body || "",
      happenedAt,
      createdAt,
      demo: !!row.demo,
      files: this.foldThumbs(row.files)
    }
  },

  async ready() {
    return true
  },

  async list() {
    const data = await this.call("list")
    return (data.entries || []).map((row) => this.fromRecord(row))
  },

  async visit(payload) {
    if (!this.key()) return 0
    const data = await this.call("visit", payload || {})
    return Number(data.visitId || 0)
  },

  async visits() {
    const data = await this.call("visits")
    return data.visits || []
  },

  // 写入、修改、删除成功后通知一下（网页用它记下"这次来访做了什么"，没挂钩子就什么也不做）
  changed(kind, entry) {
    try {
      if (typeof this.onChange === "function") this.onChange(kind, entry)
    } catch (error) {}
  },

  async save(entry) {
    const isNew = !entry.objectId
    const data = await this.call("save", {
      entry: {
        ...entry,
        files: await this.packFiles(entry.files)
      }
    })
    const saved = this.fromRecord(data.entry || entry)
    this.changed(isNew ? "add" : "edit", saved || entry)
    return saved
  },

  async remove(entry) {
    if (!entry?.objectId) return
    await this.call("remove", { objectId: entry.objectId })
    this.changed("del", entry)
  }
}

window.Cloud = Cloud
