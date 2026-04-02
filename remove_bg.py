from PIL import Image
import os

input_path = "frontend/public/logo2.png"
output_path = "frontend/public/logo_transparent.png"

try:
    img = Image.open(input_path).convert("RGBA")
    datas = img.getdata()

    newData = []
    # Replace white (or near white) with transparent
    for item in datas:
        # white is (255, 255, 255)
        # using a threshold to catch near-white compression artifacts
        if item[0] > 240 and item[1] > 240 and item[2] > 240:
            newData.append((255, 255, 255, 0))
        else:
            newData.append(item)

    img.putdata(newData)
    img.save(output_path, "PNG")
    print(f"Successfully saved {output_path}")
except Exception as e:
    print(f"Error: {e}")
