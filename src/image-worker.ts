import { encode } from '@jsquash/webp'

type WorkerRequest = { id: string; file: File }
type WorkerResult = { proxy?: Blob; thumbnail?: Blob; width: number; height: number }

async function webp(canvas: OffscreenCanvas, screenshotLike: boolean) {
  const context = canvas.getContext('2d', { alpha: true })
  if (!context) throw new Error('Canvas context unavailable.')
  try { return new Blob([await encode(context.getImageData(0, 0, canvas.width, canvas.height), (screenshotLike ? { lossless: 1, quality: 100 } : { quality: 92, method: 4 }) as never)], { type: 'image/webp' }) }
  catch { return canvas.convertToBlob({ type: 'image/webp', quality: screenshotLike ? 1 : .92 }) }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, file } = event.data
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image', premultiplyAlpha: 'premultiply' })
    const screenshotLike = file.type === 'image/png' || file.type === 'image/webp'
    const render = async (maxSide: number) => {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
      const context = canvas.getContext('2d', { alpha: true })!
      context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return webp(canvas, screenshotLike)
    }
    const [proxy, thumbnail] = await Promise.all([render(2048), render(360)])
    const result: WorkerResult = { width: bitmap.width, height: bitmap.height, proxy: proxy.size < file.size ? proxy : undefined, thumbnail: thumbnail.size < file.size ? thumbnail : undefined }
    bitmap.close()
    self.postMessage({ id, result })
  } catch (error) { self.postMessage({ id, error: error instanceof Error ? error.message : 'Image processing failed.' }) }
}
