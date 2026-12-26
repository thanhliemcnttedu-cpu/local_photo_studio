import refImg2166 from '../assets/reference-looks/ref_img_2166.jpg';
import refTlpt5601 from '../assets/reference-looks/ref_tlpt5601.jpg';
import refTlpt5601Copy from '../assets/reference-looks/ref_tlpt5601_copy.jpg';
import refTlpt5644 from '../assets/reference-looks/ref_tlpt5644.jpg';
import refTlpt5740 from '../assets/reference-looks/ref_tlpt5740.jpg';
import refTlpt5740_1 from '../assets/reference-looks/ref_tlpt5740_1.jpg';
import refTlpt6121Hd from '../assets/reference-looks/ref_tlpt6121hd.jpg';
import refTlpt6121Hdt from '../assets/reference-looks/ref_tlpt6121hdt.jpg';
import refTlpt6141 from '../assets/reference-looks/ref_tlpt6141.jpg';

export interface BuiltinReferenceLook {
  id: string;
  fileName: string;
  name: string;
  description: string;
  tag: string;
  imageUrl: string;
}

// 9 ảnh mẫu đã chỉnh màu gốc từ thư mục "Preset mau tich hop" — nhúng trực tiếp vào phần mềm (100% offline)
export const BUILTIN_REFERENCE_LOOKS: BuiltinReferenceLook[] = [
  {
    id: 'ref_img_2166',
    fileName: 'IMG_2166.JPG',
    name: 'IMG 2166 · Sự kiện sáng trong',
    description: 'Da trắng hồng tự nhiên, nền sáng sạch, giữ màu đỏ/trắng rực rỡ.',
    tag: 'Sự kiện',
    imageUrl: refImg2166,
  },
  {
    id: 'ref_tlpt5601',
    fileName: 'TLPT5601.jpg',
    name: 'TLPT 5601 · Nắng ấm rực',
    description: 'Ánh nắng vàng dịu góc phải, xanh lá tươi mát, da sáng nhẹ.',
    tag: 'Ngoại cảnh',
    imageUrl: refTlpt5601,
  },
  {
    id: 'ref_tlpt5601_copy',
    fileName: 'TLPT5601 - Copy.jpg',
    name: 'TLPT 5601 Copy · Dịu mát',
    description: 'Tông xanh dịu mắt, giảm vàng nắng, chuyển sáng tối mượt.',
    tag: 'Chân dung',
    imageUrl: refTlpt5601Copy,
  },
  {
    id: 'ref_tlpt5644',
    fileName: 'TLPT5644.jpg',
    name: 'TLPT 5644 · Chân dung trắng hồng',
    description: 'Tôn da sáng mịn, hậu cảnh xanh lá dịu nhẹ và trong trẻo.',
    tag: 'Chân dung',
    imageUrl: refTlpt5644,
  },
  {
    id: 'ref_tlpt5740',
    fileName: 'TLPT5740.JPG',
    name: 'TLPT 5740 · Ngoài trời trong dịu',
    description: 'Ánh sáng cân bằng, chi tiết sắc nét, tông màu trung thực.',
    tag: 'Ngoại cảnh',
    imageUrl: refTlpt5740,
  },
  {
    id: 'ref_tlpt5740_1',
    fileName: 'TLPT5740_1.jpg',
    name: 'TLPT 5740_1 · Nắng chiều vàng ấm',
    description: 'Thêm lớp nắng vàng ấm phía sau, nổi bật chủ thể ngược sáng.',
    tag: 'Ngoại cảnh',
    imageUrl: refTlpt5740_1,
  },
  {
    id: 'ref_tlpt6121hd',
    fileName: 'TLPT6121HD.jpg',
    name: 'TLPT 6121HD · Tuyết lạnh trong',
    description: 'Tông trắng lạnh sạch, nền tuyết xanh xám sâu, da nổi bật.',
    tag: 'Màu lạnh',
    imageUrl: refTlpt6121Hd,
  },
  {
    id: 'ref_tlpt6121hdt',
    fileName: 'TLPT6121HDT.jpg',
    name: 'TLPT 6121HDT · Tuyết sáng mịn',
    description: 'Nâng sáng mềm mại trên nền tuyết trắng, tương phản hài hòa.',
    tag: 'Màu lạnh',
    imageUrl: refTlpt6121Hdt,
  },
  {
    id: 'ref_tlpt6141',
    fileName: 'TLPT6141.jpg',
    name: 'TLPT 6141 · Noel tương phản',
    description: 'Nền đỏ xanh đậm chiều sâu, chủ thể sáng trắng nổi khối rõ.',
    tag: 'Concept',
    imageUrl: refTlpt6141,
  },
];
