"""纯透明背景抠图（无白描边），用于 3D 猫咪形象透明化。stdin/stdout 均为二进制。"""
import io, os, sys, json
from collections import deque
from pathlib import Path
from PIL import Image, ImageOps, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 24000000


def fill_interior_holes(image):
    """修补前景主体内部被误判为透明/半透明的空洞（尤其针对白猫/布偶猫高光白毛）。"""
    width, height = image.size
    alpha = image.getchannel('A')
    px = alpha.load()
    visited = bytearray(width * height)
    queue = deque()

    def seed(x, y):
        idx = y * width + x
        # 放宽到 alpha < 200，让外部连通正常穿过外轮廓半透明柔化边缘，
        # 避免把外圈抗锯齿边缘误当内部空洞强行置为 255 形成黑边。
        if visited[idx] or px[x, y] >= 200:
            return
        visited[idx] = 1
        queue.append((x, y))

    for x in range(width):
        seed(x, 0)
        seed(x, height - 1)
    for y in range(1, height - 1):
        seed(0, y)
        seed(width - 1, y)

    while queue:
        x, y = queue.popleft()
        if x > 0:
            seed(x - 1, y)
        if x + 1 < width:
            seed(x + 1, y)
        if y > 0:
            seed(x, y - 1)
        if y + 1 < height:
            seed(x, y + 1)

    # 凡是从四边背景无法连通的内部像素，均属于猫身内部，强制恢复不透明防止像素丢失
    for y in range(height):
        row = y * width
        for x in range(width):
            if not visited[row + x] and px[x, y] < 255:
                px[x, y] = 255

    image.putalpha(alpha)
    return image


def cutout(data, session_factory=None):
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
        if image.width * image.height > 24000000 or min(image.size) < 64:
            raise ValueError('INVALID_IMAGE')
        image = ImageOps.exif_transpose(image).convert('RGBA')
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError):
        raise ValueError('INVALID_IMAGE')

    image.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
    alpha = image.getchannel('A')

    # 若原图已有透明通道则直接保留
    if alpha.getextrema()[0] >= 250:
        model = os.environ.get('STICKER_MODEL', 'u2net')
        if model not in ('u2net', 'u2netp', 'isnet-general-use'):
            raise ValueError('CUTOUT_UNAVAILABLE')
        model_path = Path(os.environ['U2NET_HOME']) / (model + '.onnx')
        if not model_path.is_file():
            raise ValueError('CUTOUT_UNAVAILABLE')
        from rembg import remove, new_session
        session = (session_factory or new_session)(model, providers=['CPUExecutionProvider'])
        image = remove(image, session=session).convert('RGBA')
        image = fill_interior_holes(image)
        alpha = image.getchannel('A')

    solid = alpha.point(lambda p: 255 if p >= 80 else 0)
    histogram = solid.histogram()
    coverage = histogram[255] / (image.width * image.height)
    bbox = solid.getbbox()
    if not bbox or coverage < 0.015 or coverage > 0.985:
        raise ValueError('NO_SUBJECT')

    # 严格对齐首页内置黑猫标准：800x800 透明画布、主体最大 720x740、水平居中、脚底距底 30px
    x0, y0, x1, y1 = bbox
    pad = 8
    bbox = (max(0, x0 - pad), max(0, y0 - pad), min(image.width, x1 + pad), min(image.height, y1 + pad))
    pet = image.crop(bbox)
    scale = min(720 / pet.width, 740 / pet.height)
    pet = pet.resize((max(1, round(pet.width * scale)), max(1, round(pet.height * scale))), Image.Resampling.LANCZOS)

    canvas = Image.new('RGBA', (800, 800), (255, 255, 255, 0))
    offset_x = max(0, (800 - pet.width) // 2)
    offset_y = max(0, 800 - 30 - pet.height)
    canvas.alpha_composite(pet, (offset_x, offset_y))

    # 将所有完全透明像素（alpha=0）的底层 RGB 统一归一化为纯白 (255,255,255,0)，
    # 防止用户保存到相册或发广场经微信压缩转 JPG 丢弃 Alpha 通道时变成死黑背景。
    opaque_mask = canvas.getchannel('A').point(lambda a: 255 if a > 0 else 0)
    white_transparent = Image.new('RGBA', canvas.size, (255, 255, 255, 0))
    canvas = Image.composite(canvas, white_transparent, opaque_mask)

    result = io.BytesIO()
    canvas.save(result, format='PNG', optimize=True)
    return result.getvalue()


if __name__ == '__main__':
    try:
        data = sys.stdin.buffer.read(15 * 1024 * 1024 + 1)
        if not data or len(data) > 15 * 1024 * 1024:
            raise ValueError('INVALID_IMAGE')
        sys.stdout.buffer.write(cutout(data))
    except Exception as exc:
        code = str(exc) if str(exc) in ('INVALID_IMAGE', 'NO_SUBJECT', 'CUTOUT_UNAVAILABLE') else 'CUTOUT_FAILED'
        print(json.dumps({'code': code}), file=sys.stderr)
        sys.exit(1)
