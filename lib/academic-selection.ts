type Entry = {id:string; source:string; value:string};
const keys = new Set(['undergraduateSchool','major','grade']);

export function academicSelection<T extends Entry>(fields:T[], checked:string[]) {
  const academic = fields.filter(f => f.source === 'profile' && keys.has(f.id)
    && f.value.trim() && !/待补充|未注明|暂无|未知|全部院系/.test(f.value));
  const ids = academic.map(f => f.id);
  const allAcademic = ids.every(id=>checked.includes(id));
  const toggle = (list:string[]) => ids.every(id=>list.includes(id))
    ? list.filter(k=>!ids.includes(k)) : Array.from(new Set([...list,...ids]));
  return {academic, allAcademic, toggle};
}
