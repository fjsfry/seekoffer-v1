import Image from 'next/image';
import type { CSSProperties } from 'react';
import styles from './campus-background.module.css';

const emblems = [
  ['清华大学', 'tsinghua.edu.cn'], ['北京大学', 'pku.edu.cn'],
  ['浙江大学', 'zju.edu.cn'], ['复旦大学', 'fudan.edu.cn'],
  ['上海交通大学', 'sjtu.edu.cn'], ['南京大学', 'nju.edu.cn'],
  ['中国科学技术大学', 'ustc.edu.cn'], ['中国人民大学', 'ruc.edu.cn'],
  ['北京航空航天大学', 'buaa.edu.cn'], ['武汉大学', 'whu.edu.cn'],
  ['厦门大学', 'xmu.edu.cn'], ['同济大学', 'tongji.edu.cn'],
  ['西安交通大学', 'xjtu.edu.cn'], ['哈尔滨工业大学', 'hit.edu.cn'],
  ['北京师范大学', 'bnu.edu.cn'], ['北京理工大学', 'bit.edu.cn'],
  ['南开大学', 'nankai.edu.cn'], ['天津大学', 'tju.edu.cn'],
  ['四川大学', 'scu.edu.cn'], ['中山大学', 'sysu.edu.cn'],
  ['华中科技大学', 'hust.edu.cn'], ['东南大学', 'seu.edu.cn'],
  ['山东大学', 'sdu.edu.cn'], ['吉林大学', 'jlu.edu.cn'],
  ['大连理工大学', 'dlut.edu.cn'], ['华东师范大学', 'ecnu.edu.cn'],
  ['华南理工大学', 'scut.edu.cn'], ['中南大学', 'csu.edu.cn'],
  ['湖南大学', 'hnu.edu.cn'], ['重庆大学', 'cqu.edu.cn'],
  ['电子科技大学', 'uestc.edu.cn'], ['西北工业大学', 'nwpu.edu.cn'],
  ['东北大学', 'neu.edu.cn'], ['兰州大学', 'lzu.edu.cn'],
  ['中国农业大学', 'cau.edu.cn'], ['中国海洋大学', 'ouc.edu.cn'],
  ['中央民族大学', 'muc.edu.cn'], ['西北农林科技大学', 'nwafu.edu.cn'],
  ['国防科技大学', 'nudt.edu.cn'],
] as const;

export function CampusBackground() {
  return <div className={styles.background} aria-hidden="true">
    {emblems.map(([name, school], index) => {
      const row = Math.floor(index / 7);
      const x = row === 5 ? 12 + (index % 7) * 25 : 5 + (index % 7) * 15 + (row % 2 ? 2 : -1);
      const size = 48 + (index % 3) * 4;
      return <span key={school} data-school={name} className={styles.emblem}
        style={{ '--x': `${x}%`, '--y': `${8 + row * 17 + (index % 3 - 1) * 2}%`,
          '--mobile-x': `${9 + (index % 5) * 20}%`, '--mobile-y': `${7 + Math.floor(index / 5) * 12}%`,
          '--size': `${size}px` } as CSSProperties}>
        <Image src={`/site-marks/${school}.${school === 'nudt.edu.cn' ? 'ico' : 'webp'}`} alt="" width={size} height={size} draggable={false} />
      </span>;
    })}
  </div>;
}
