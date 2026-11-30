import { Container } from '../components/layout/Container'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { SmartImage } from '../components/ui/SmartImage'
import type { SmartImageSource } from '../components/ui/SmartImage'

/**
 * Development-only test bench for the adaptive image display (route /dev/images, not linked in the UI).
 * Real Wikimedia Commons files covering the awkward shapes: tall, wide, square, panoramic, low resolution.
 */
const samples: Array<{ case: string; image: SmartImageSource }> = [
  {
    "case": "tall",
    "image": {
      "title": "Eiffel Tower (tall)",
      "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg/960px-Tour_Eiffel_Wikimedia_Commons.jpg",
      "largeUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg/1920px-Tour_Eiffel_Wikimedia_Commons.jpg",
      "fullUrl": "https://upload.wikimedia.org/wikipedia/commons/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg",
      "srcset": [
        {
          "width": 330,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg/330px-Tour_Eiffel_Wikimedia_Commons.jpg"
        },
        {
          "width": 500,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg/500px-Tour_Eiffel_Wikimedia_Commons.jpg"
        },
        {
          "width": 960,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg/960px-Tour_Eiffel_Wikimedia_Commons.jpg"
        },
        {
          "width": 1280,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg/1280px-Tour_Eiffel_Wikimedia_Commons.jpg"
        },
        {
          "width": 1920,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg/1920px-Tour_Eiffel_Wikimedia_Commons.jpg"
        },
        {
          "width": 2900,
          "url": "https://upload.wikimedia.org/wikipedia/commons/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg"
        }
      ],
      "width": 2900,
      "height": 5367,
      "author": "Benh LIEU SONG",
      "licence": "Public domain",
      "licenceUrl": null,
      "sourceUrl": "https://commons.wikimedia.org/wiki/File:Tour_Eiffel_Wikimedia_Commons.jpg"
    }
  },
  {
    "case": "wide",
    "image": {
      "title": "Marina Bay Sands skyline (wide)",
      "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/960px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg",
      "largeUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/1920px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg",
      "fullUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/3840px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg",
      "srcset": [
        {
          "width": 330,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/330px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg"
        },
        {
          "width": 500,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/500px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg"
        },
        {
          "width": 960,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/960px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg"
        },
        {
          "width": 1280,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/1280px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg"
        },
        {
          "width": 1920,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/1920px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg"
        },
        {
          "width": 3840,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Marina_Bay_Sands_Hotel_3_(31345110894).jpg/3840px-Marina_Bay_Sands_Hotel_3_(31345110894).jpg"
        }
      ],
      "width": 4536,
      "height": 2816,
      "author": "Tony Hisgett from Birmingham, UK",
      "licence": "CC BY 2.0",
      "licenceUrl": "https://creativecommons.org/licenses/by/2.0",
      "sourceUrl": "https://commons.wikimedia.org/wiki/File:Marina_Bay_Sands_Hotel_3_(31345110894).jpg"
    }
  },
  {
    "case": "square",
    "image": {
      "title": "Taj Mahal mosque (square)",
      "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg/960px-20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg",
      "largeUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg/1920px-20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg",
      "fullUrl": "https://upload.wikimedia.org/wikipedia/commons/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg",
      "srcset": [
        {
          "width": 330,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg/330px-20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg"
        },
        {
          "width": 500,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg/500px-20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg"
        },
        {
          "width": 960,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg/960px-20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg"
        },
        {
          "width": 1280,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg/1280px-20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg"
        },
        {
          "width": 1920,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg/1920px-20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg"
        },
        {
          "width": 3673,
          "url": "https://upload.wikimedia.org/wikipedia/commons/3/3b/20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg"
        }
      ],
      "width": 3673,
      "height": 3480,
      "author": "Jakub Hałun",
      "licence": "CC BY-SA 4.0",
      "licenceUrl": "https://creativecommons.org/licenses/by-sa/4.0",
      "sourceUrl": "https://commons.wikimedia.org/wiki/File:20191204_Mosque%2C_Taj_Mahal%2C_Agra_0650_6557.jpg"
    }
  },
  {
    "case": "panoramic",
    "image": {
      "title": "Japanese lanterns (panoramic 7:1)",
      "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Japanese_lanterns_banner.jpg/960px-Japanese_lanterns_banner.jpg",
      "largeUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Japanese_lanterns_banner.jpg/1920px-Japanese_lanterns_banner.jpg",
      "fullUrl": "https://upload.wikimedia.org/wikipedia/commons/9/98/Japanese_lanterns_banner.jpg",
      "srcset": [
        {
          "width": 330,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Japanese_lanterns_banner.jpg/330px-Japanese_lanterns_banner.jpg"
        },
        {
          "width": 500,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Japanese_lanterns_banner.jpg/500px-Japanese_lanterns_banner.jpg"
        },
        {
          "width": 960,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Japanese_lanterns_banner.jpg/960px-Japanese_lanterns_banner.jpg"
        },
        {
          "width": 1280,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Japanese_lanterns_banner.jpg/1280px-Japanese_lanterns_banner.jpg"
        },
        {
          "width": 1920,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Japanese_lanterns_banner.jpg/1920px-Japanese_lanterns_banner.jpg"
        },
        {
          "width": 2100,
          "url": "https://upload.wikimedia.org/wikipedia/commons/9/98/Japanese_lanterns_banner.jpg"
        }
      ],
      "width": 2100,
      "height": 300,
      "author": "JurriaanH",
      "licence": "CC BY-SA 3.0",
      "licenceUrl": "https://creativecommons.org/licenses/by-sa/3.0",
      "sourceUrl": "https://commons.wikimedia.org/wiki/File:Japanese_lanterns_banner.jpg"
    }
  },
  {
    "case": "lowres",
    "image": {
      "title": "Butrint (low resolution 640×480)",
      "url": "https://upload.wikimedia.org/wikipedia/commons/9/94/Butrint%2C_Albania.jpg",
      "largeUrl": "https://upload.wikimedia.org/wikipedia/commons/9/94/Butrint%2C_Albania.jpg",
      "fullUrl": "https://upload.wikimedia.org/wikipedia/commons/9/94/Butrint%2C_Albania.jpg",
      "srcset": [
        {
          "width": 330,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/94/Butrint%2C_Albania.jpg/330px-Butrint%2C_Albania.jpg"
        },
        {
          "width": 500,
          "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/94/Butrint%2C_Albania.jpg/500px-Butrint%2C_Albania.jpg"
        },
        {
          "width": 640,
          "url": "https://upload.wikimedia.org/wikipedia/commons/9/94/Butrint%2C_Albania.jpg"
        }
      ],
      "width": 640,
      "height": 480,
      "author": "Marc Morell",
      "licence": "CC BY-SA 3.0",
      "licenceUrl": "http://creativecommons.org/licenses/by-sa/3.0/",
      "sourceUrl": "https://commons.wikimedia.org/wiki/File:Butrint%2C_Albania.jpg"
    }
  }
]

export function ImageLabPage() {
  return (
    <Container>
      <PageHeader title="Image display test bench" description="Hero (top) and card (bottom) rendering of five real photos with different shapes." />
      <div className="space-y-6">
        {samples.map((s) => (
          <Card key={s.case} className="overflow-hidden" data-case={s.case}>
            <SmartImage variant="hero" zoomable image={s.image} alt={s.image.title ?? s.case} />
            <div className="grid gap-4 p-4 sm:grid-cols-3">
              <div className="overflow-hidden rounded-card border border-line" data-card={s.case}>
                <SmartImage variant="card" zoomable image={s.image} alt={s.image.title ?? s.case} />
                <div className="p-3 text-sm">{s.image.title} · {s.image.width}×{s.image.height}</div>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </Container>
  )
}
