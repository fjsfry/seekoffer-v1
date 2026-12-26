import {it, expect} from 'vitest';
import {academicSelection} from '../lib/academic-selection';
const fields=['name','phone','email','targetMajor','targetRegion','targetSchool','undergraduateSchool','major','grade']
  .map(id=>({id,source:'profile',value:'示例'}));
it('only toggles the three maintained academic fields, retaining explicit choices',()=>{
  const {toggle}=academicSelection(fields,['phone']);
  const result=toggle(['phone','major']);
  expect(result).toEqual(['phone','major','undergraduateSchool','grade']);
  expect(toggle(result)).toEqual(['phone']);
});
it('never reselects an edited, missing or placeholder value',()=>{
  expect(academicSelection([{id:'grade',value:'未知',source:'profile'},
    {id:'major',value:'计算机',source:'manual'},{id:'undergraduateSchool',value:' ',source:'profile'}],[]).toggle([])).toEqual([]);
});
