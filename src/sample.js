import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const PAGES = [
  {
    heading: 'The Library at the End of the Lane',
    body: [
      'Mira had lived beside the old library for eleven years, and for eleven years she had never once gone inside. It leaned a little to the left, as old things do when they have grown tired of standing straight. Its windows glowed amber by evening, though Mira never saw anyone enter or leave.',
      '“Libraries are for people who have forgotten how to be bored,” her brother used to say. But one October evening, when the rain came down in long silver threads and the street lamps wore halos of mist, Mira found the library door standing open — and a small brass key, still warm, lying on the welcome mat.',
      'She picked it up. Somewhere inside the building, a page turned by itself. Then another. It sounded, impossibly, like the library was reading over her shoulder.',
    ]
  },
  {
    heading: 'A Key for Every Reader',
    body: [
      'The key fit no lock Mira could find, which is how she knew it was important. Keys that fit nothing are always waiting for the right door. She tried it on the library gate, on her own front door, on the tea tin where her grandmother kept buttons and secrets. Nothing.',
      'That night she dreamed of a staircase that descended through the floor of her bedroom, lit by rows of paper lanterns. At the bottom stood a desk, and on the desk a book with her name written across the spine in gold — a book she had not yet read, about a library she had not yet entered.',
      'In the morning the key was gone from her bedside table. In its place lay a postcard. It read: RETURN TO SENDER. SEE YOU SOON. — THE LIBRARIAN.',
    ]
  },
  {
    heading: 'What the Rain Said',
    body: [
      'It rained for nine days straight, and during those nine days the library windows changed. Instead of showing shelves and lamps, they showed places: a desert road at dusk, a ship in a green sea, a city where it never stopped snowing. People walking past pretended not to notice. Mira noticed. Mira noticed very much.',
      'On the ninth evening she put on her boots, took her umbrella, and crossed the lane. The door, which had been open before, was shut now — but there was a knocker shaped like an owl, and when she knocked, it blinked.',
      '“We wondered when you would be ready,” said the librarian, opening the door before Mira had finished raising her hand. He was tall and made entirely of patience. “Every reader gets one key. Most people lose theirs under the sofa.”',
    ]
  },
  {
    heading: 'The Reading Room',
    body: [
      'Inside, the library was larger than its outside allowed — as libraries tend to be. Reading rooms opened off one another like chapters. In the first, an old man was reading a book that read him back; his eyebrows rose and fell with every line. In the second, a child slept in a window seat, dreaming so loudly the lamps flickered.',
      'Mira’s book waited on a table by the fire: her name in gold, and beneath it, in smaller letters, TO BE CONTINUED. She opened it with both hands, the way you hold something that might be a bird.',
      'The first page was blank except for one sentence: START WHERE YOU ARE. Mira read it three times. Then the fire sighed, the rain softened, and the story — her story, which she had somehow been living without reading — began to turn its own pages.',
    ]
  },
  {
    heading: 'Backmatter & Beginnings',
    body: [
      'Mira stayed until the lamps burned low. She emerged into the lane with rain-washed streets shining and her pockets full of bookmarks she did not remember collecting: a feather, a pressed violet, a ticket stub for a train she had never taken. Each one marked a page she intended to live more carefully.',
      'The librarian walked her to the door. “Come back when you are ready for the next chapter,” he said. “The key will find you again. It always does.”',
      'And it did — on her birthday, on a grey Tuesday, once years later under a pile of winter scarves. But that is another page, in another book, in the library at the end of the lane — which is, of course, wherever you happen to be reading now.',
    ]
  }
];

function wrapText(text, maxChars) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) {
      lines.push(line);
      line = w;
    } else {
      line = (line + ' ' + w).trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function generateSamplePdfBlob() {
  const doc = await PDFDocument.create();
  doc.setTitle('The Library at the End of the Lane — a Grimoire sample');
  doc.setAuthor('Grimoire');
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = await doc.embedFont(StandardFonts.TimesRomanItalic);

  const W = 595;
  const H = 842;
  const margin = 64;
  const ink = rgb(0.23, 0.17, 0.11);
  const accent = rgb(0.54, 0.35, 0.17);
  const paper = rgb(0.976, 0.937, 0.847);

  // cover page
  {
    const page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: paper });
    page.drawRectangle({ x: 28, y: 28, width: W - 56, height: H - 56, borderColor: accent, borderWidth: 1.5 });
    const titleLines = ['The Library', 'at the End', 'of the Lane'];
    let y = H - 250;
    page.drawText('* * *', { x: W / 2 - 24, y: y + 90, size: 20, font: serif, color: accent });
    for (const line of titleLines) {
      const w = serifBold.widthOfTextAtSize(line, 34);
      page.drawText(line, { x: (W - w) / 2, y, size: 34, font: serifBold, color: ink });
      y -= 44;
    }
    const sub = 'a short story';
    page.drawText(sub, { x: (W - serifItalic.widthOfTextAtSize(sub, 16)) / 2, y: y - 6, size: 16, font: serifItalic, color: accent });
    const note = 'Built-in sample — generated by Grimoire so you can try the 3D reader instantly.';
    let ny = 150;
    for (const line of wrapText(note, 52)) {
      page.drawText(line, { x: (W - serif.widthOfTextAtSize(line, 11)) / 2, y: ny, size: 11, font: serif, color: ink });
      ny -= 16;
    }
  }

  PAGES.forEach((section, idx) => {
    const page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: paper });
    let y = H - margin - 10;
    const headingSize = 21;
    for (const line of wrapText(section.heading, 40)) {
      page.drawText(line, { x: margin, y, size: headingSize, font: serifBold, color: ink });
      y -= 28;
    }
    y -= 14;
    page.drawLine({ start: { x: margin, y: y + 6 }, end: { x: W - margin, y: y + 6 }, color: accent, thickness: 0.8 });
    y -= 18;
    for (const para of section.body) {
      for (const line of wrapText(para, 68)) {
        page.drawText(line, { x: margin, y, size: 13.5, font: serif, color: ink, lineHeight: 19 });
        y -= 19;
      }
      y -= 12;
    }
    const num = String(idx + 2);
    page.drawText(num, { x: (W - serif.widthOfTextAtSize(num, 11)) / 2, y: 40, size: 11, font: serif, color: accent });
  });

  const bytes = await doc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}
