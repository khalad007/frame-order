export class Heap {
  items = [];

  constructor(compare) {
    this.compare = compare;
  }

  peek() {
    return this.items[0];
  }

  push(item) {
    const { items, compare } = this;
    let index = items.length;
    items.push(item);
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (compare(items[parent], item) <= 0) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = item;
  }

  replaceTop(item) {
    const { items, compare } = this;
    let index = 0;
    while (index * 2 + 1 < items.length) {
      let child = index * 2 + 1;
      if (child + 1 < items.length && compare(items[child + 1], items[child]) < 0) child++;
      if (compare(item, items[child]) <= 0) break;
      items[index] = items[child];
      index = child;
    }
    items[index] = item;
  }

  pop() {
    const top = this.peek();
    const last = this.items.pop();
    if (this.items.length) this.replaceTop(last);
    return top;
  }
}
