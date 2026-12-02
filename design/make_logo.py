from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen
import sys
f = TTFont('/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf')
gs = f.getGlyphSet()
name = f.getBestCmap()[ord('A')]
g = gs[name]
bp = BoundsPen(gs); g.draw(bp)
xmin, ymin, xmax, ymax = bp.bounds
S = 512
cap = 202.0            # cap height (Ustokhona/Oddi standard: 101/256)
baseline = 357.0       # 178.5/256
scale = cap / (ymax - ymin)
gw = (xmax - xmin) * scale
dot_d = 60.0
gap = 18.0
group_w = gw + gap + dot_d
group_center = 268.0   # optical centre used by the family (~134/256)
left = group_center - group_w / 2
# transform: x' = (x - xmin)*scale + left ; y' = baseline - (y - ymin)*scale
pen = SVGPathPen(gs, ntos=lambda v: ('%.2f' % v).rstrip('0').rstrip('.'))
tp = TransformPen(pen, (scale, 0, 0, -scale, left - xmin*scale, baseline + ymin*scale))
g.draw(tp)
d = pen.getCommands()
cx = left + gw + gap + dot_d/2
cy = baseline - dot_d/2
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <title>Anjom</title>
  <!-- Ustokhona family icon: orange squircle + white Inter Bold letter + yellow dot -->
  <rect id="bg" x="14" y="14" width="484" height="484" rx="120" fill="#F25C19"/>
  <path id="letter" fill="#FFFFFF" d="{d}"/>
  <circle id="dot" cx="{cx:.1f}" cy="{cy:.1f}" r="{dot_d/2:.0f}" fill="#FED800"/>
</svg>
'''
# full-bleed variant for maskable / apple-touch (no transparent margin, content in safe zone)
inner = 0.78
t = (1-inner)*256
svg_mask = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#F25C19"/>
  <g transform="translate({t:.1f} {t:.1f}) scale({inner})">
    <path fill="#FFFFFF" d="{d}"/>
    <circle cx="{cx:.1f}" cy="{cy:.1f}" r="{dot_d/2:.0f}" fill="#FED800"/>
  </g>
</svg>
'''
open('icon.svg','w').write(svg)
open('icon-maskable.svg','w').write(svg_mask)
print(gw, left, cx)
