require('dotenv').config();
const path = require('path');
const { scrapeVimoUS } = require('./scrapeVimoUS');
const { publishMultiPhotoPost } = require('./facebook');

function todayVN() {
  return new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

async function main() {
  const outDir = path.join(__dirname, '..', 'output');
  const { images, reportText } = await scrapeVimoUS(outDir);

  console.log(`--- Đã chụp xong ${images.length} ảnh vĩ mô Mỹ + nội dung phân tích ---`);
  console.log('Ảnh:', images);
  console.log(`Độ dài phân tích: ${reportText.length} ký tự`);

  const title = `CẬP NHẬT VĨ MÔ KINH TẾ MỸ ngày ${todayVN()} (Bài viết tổng hợp bằng AI)`;
  const message = `${title}\n\n${reportText}`;

  const dryRun = process.env.DRY_RUN === '1' || !process.env.FB_PAGE_ID || !process.env.FB_PAGE_ACCESS_TOKEN;
  if (dryRun) {
    console.log('\n[DRY RUN] Chưa đăng lên Facebook (thiếu FB_PAGE_ID / FB_PAGE_ACCESS_TOKEN, hoặc DRY_RUN=1).');
    console.log('Nội dung caption sẽ đăng:\n');
    console.log(message);
    return;
  }

  const post = await publishMultiPhotoPost({
    pageId: process.env.FB_PAGE_ID,
    accessToken: process.env.FB_PAGE_ACCESS_TOKEN,
    imagePaths: images,
    message,
  });
  console.log('Đăng bài thành công:', post);
}

main().catch((err) => {
  console.error('Lỗi:', err);
  process.exit(1);
});
