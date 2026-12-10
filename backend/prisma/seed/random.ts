export const number = (min: number, max: number) =>
  Math.floor(Math.random() * (max - min + 1)) + min;
export const date = (start = new Date(2022, 0, 1), end = new Date()) =>
  new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
