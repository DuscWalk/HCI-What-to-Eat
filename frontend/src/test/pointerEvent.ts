// jsdom 没有 PointerEvent：fireEvent.pointerXxx 会退化成不带坐标的普通事件。测试手势时补一个最小实现。
// 可传 timeStamp 固定事件时间，让拖动速度不受测试运行快慢影响。
if (typeof window.PointerEvent === 'undefined') {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? 'mouse';
      const { timeStamp } = init as { timeStamp?: number };
      if (timeStamp !== undefined) Object.defineProperty(this, 'timeStamp', { value: timeStamp });
    }
  }
  window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
}
export {};
