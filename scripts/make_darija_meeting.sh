#!/usr/bin/env bash
# Generates samples/darija_meeting.wav: a scripted meeting fully in Moroccan Darija (Arabic script).
# macOS ships a single Arabic voice (Majed), so the three speakers are made distinct by pitch-shifting it.
# Usage: scripts/make_darija_meeting.sh
set -euo pipefail
cd "$(dirname "$0")/.."
VOICE="Majed"
say -v '?' | grep -q "^$VOICE " || { echo "macOS voice '$VOICE' not installed (System Settings > Accessibility > Spoken Content)"; exit 1; }
P=samples/.darija_parts
rm -rf "$P"; mkdir -p "$P"
i=0
line() { # pitch factor, text   (A=Ahmed 1.0, M=Mohamed 0.86, S=Salma 1.22)
  i=$((i+1)); local n; n=$(printf "%03d" $i)
  say -v "$VOICE" -r 175 -o "$P/$n.aiff" "$2"
  ffmpeg -y -hide_banner -loglevel error -i "$P/$n.aiff" \
    -af "asetrate=22050*$1,aresample=22050,atempo=1/$1" -ac 1 -ar 22050 "$P/$n.wav"
}
A=1.0; M=0.86; S=1.22
line $A "السلام عليكم جميع، يلاه نبداو. أنا أحمد. اليوم غادي نهضرو على الخدمة ديال تسجيل الدخول فالتطبيق ديال التيليفون."
line $M "وعليكم السلام. أنا محمد، معاكم."
line $S "وعليكم السلام، أنا سلمى."
line $A "خاصنا نديرو تسجيل الدخول قبل الإصدار الجاي."
line $M "كنظن بلي الدخول بحساب جوجل حسن من الإيميل وكلمة السر."
line $S "متافقة معاك، الناس ما بقاوش كيبغيو يعمرو بزاف ديال الخانات."
line $A "واخا، قررنا: غادي نزيدو الدخول بجوجل فالإصدار الجاي."
line $A "محمد، واش تقدر تتكلف بالواجهة البرمجية ديال تسجيل الدخول؟"
line $M "إيه، ما فيها باس، غادي نديرها."
line $A "شحال غادي ياخد ليك ديال الوقت؟"
line $M "تقريبا سيمانة. نساليها نهار الخميس الجاي إن شاء الله."
line $A "مزيان. دابا عندنا مشكل فالخلاص. الكليان كيشوفو أخطاء ملي كيبغيو يخلصو."
line $S "شفت هاد الشي البارح، كاينة شي حاجة فالصفحة ديال الخلاص كتطيح."
line $A "خاص شي واحد يقلب على هاد المشكل ديال الخلاص."
line $S "أنا غادي نشوفو، ونعطيكم الجديد غدا فالصباح."
line $A "شكرا سلمى. وزيد، خاص الربط مع سترايب يسالا قبل نهار الجمعة. هادي أولوية كبيرة."
line $S "واخا، غادي نسالي سترايب قبل الجمعة."
line $A "وأنا غادي نصيفط التقرير للمدير غدا."
line $M "واش خاصنا حتى الدخول بحساب آبل؟"
line $A "سؤال مزيان. نتناقشو فيه السيمانة الجاية."
line $S "وشنو بالنسبة للتصميم الجديد ديال الصفحة الرئيسية؟ واش وافقو عليه؟"
line $A "مازال، باقي ما جاوبوناش. نخليوها للاجتماع الجاي."
line $M "عندي واحد الملاحظة: السيرفر ديال التجارب طايح من الصباح."
line $A "محمد، عافاك عاود شعلو اليوم قبل الليل."
line $M "واخا، غادي نشوفو دابا."
line $A "مزيان. إذن نعاودو: محمد على الواجهة البرمجية والسيرفر، سلمى على مشكل الخلاص وسترايب، وأنا على التقرير. الله يعطيكم الصحة، بسلامة."
line $S "الله يعاونكم، بسلامة."
ffmpeg -y -hide_banner -loglevel error -f lavfi -i anullsrc=r=22050:cl=mono -t 0.6 "$P/gap.wav"
(cd "$P" && for f in [0-9]*.wav; do echo "file '$f'"; echo "file 'gap.wav'"; done > list.txt)
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$P/list.txt" -ar 16000 -ac 1 samples/darija_meeting.wav
rm -rf "$P"
echo "wrote samples/darija_meeting.wav"
