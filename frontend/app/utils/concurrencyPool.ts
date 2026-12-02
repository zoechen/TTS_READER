/**
 * 限制並發數量的非同步任務佇列（預設 maxConcurrency = 3），
 * 用於背景 TTS 合成池避免觸發雲端 API Rate Limit。
 */
export class ConcurrencyPool {
  private active = 0
  private queue: Array<() => void> = []

  constructor(private readonly maxConcurrency = 3) {}

  run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const exec = () => {
        this.active++
        task()
          .then(resolve, reject)
          .finally(() => {
            this.active--
            const next = this.queue.shift()
            if (next) next()
          })
      }
      if (this.active < this.maxConcurrency) exec()
      else this.queue.push(exec)
    })
  }

  get pendingCount() { return this.queue.length }
  get activeCount() { return this.active }
}
