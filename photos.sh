mkdir -p public/art .cache
fetch(){
  curl -fsSL --max-time 35 "https://images.unsplash.com/photo-$2?w=1600&q=85" -o .cache/$1.jpg || curl -fsSL --max-time 45 "https://images.unsplash.com/photo-$2" -o .cache/$1.jpg || return 1
  node --input-type=module -e "import sharp from 'sharp'; await sharp('.cache/$1.jpg').resize({width: $3}).webp({quality:86}).toFile('public/art/$1.webp')"
}
fetch hero 1470071459604-3b5ec3a7fe05 2200 &
fetch peak 1464822759023-fed622ff2c3b 1100 &
fetch woman 1534528741775-53994a69daeb 1000 &
fetch japan 1493976040374-85c8e12f0c0e 1100 &
fetch space 1446776811953-b23d57bd21aa 1100 &
wait
fetch jelly 1498623116890-37e912163d5d 1000 &
fetch dune 1509316785289-025f5b846b35 1200 &
fetch forest 1441974231531-c6227db76b6e 1100 &
fetch mist 1470770841072-f978cf4d019e 1600 &
fetch city 1519501025264-65ba15a82390 1100 &
wait
fetch wave 1518837695005-2083093ee35b 1200 &
fetch girl 1524504388940-b1c1722653e1 1000 &
fetch cosmos 1462331940025-496dfbfc7564 1100 &
fetch cabin 1511818966892-d7d671e672a2 1100 &
fetch moon 1470252649378-9c29740c9fa8 1100 &
wait
ls public/art