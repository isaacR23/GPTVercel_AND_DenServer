export const is_empty = (value: any) => {
  return value === null || value === undefined || value === '' || value === 0 || value === false || JSON.stringify(value) === '{}';
}