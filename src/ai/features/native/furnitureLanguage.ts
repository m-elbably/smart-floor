import { catalogItem, type CatalogItem } from '@/catalog'
import type { Values } from '@/ai/a2ui/protocol'
import type { Item } from '@/types'

// Match whole words from the current cards, including qualifiers such as "(2-seat)".
// Never resolve a numbered choice by its position in a changing list.
export function cardChoice(text: string, cards: CatalogItem[]) {
  const choice = text
    .trim()
    .replace(/[.!?]$/, '')
    .replace(/^(?:i (?:want|choose|prefer)|select|choose|use)\s+/i, '')
    .replace(/^the\s+/i, '')
    .replace(/\s+one$/i, '')
    .toLowerCase()
  const exact = cards.filter((c) => c.id === choice || c.name.toLowerCase() === choice)
  if (exact.length) return exact.length === 1 ? exact[0].id : undefined
  const words = (s: string) =>
    s
      .toLowerCase()
      .replace(/[-()\s]+/g, ' ')
      .trim()
  const phrase = words(choice)
  if (!phrase || /^\d+$/.test(phrase)) return
  const found = cards.filter((c) => (' ' + words(c.name) + ' ').includes(' ' + phrase + ' '))
  if (found.length === 1) return found[0].id
}

type Edit = {
  verb: 'rotate' | 'move' | 'resize' | 'rename' | 'recolor'
  subject: string
  values: (item: Item) => Values
}

// Convert an explicit delta into ordinary editor fields. Keep the selected instance,
// absolute values and revision together through validation and approval.
export function editPhrase(text: string): Edit | undefined {
  const relative = /^make (.+?) (\d+(?:\.\d+)?)\s*% (bigger|larger|smaller)$/i.exec(text)
  if (relative)
    return editPhrase(
      (/^smaller$/i.test(relative[3]) ? 'Decrease' : 'Increase') +
        ' size of ' +
        relative[1] +
        ' by ' +
        relative[2] +
        '%'
    )
  const finish = /^change (?:the )?(?:colou?r|finish) of (.+)$/i.exec(text)
  if (finish && !/ to /i.test(finish[1])) return { verb: 'recolor', subject: finish[1], values: () => ({}) }
  const color = /^recolou?r (.+?) to (.+)$/i.exec(text)
  if (color)
    return {
      verb: 'recolor',
      subject: color[1],
      values(item): Values {
        const choices = catalogItem(item.catalogId)?.variants?.filter((v) =>
          [v.id, v.name].some((s) => s.toLowerCase() === color[2].toLowerCase())
        )
        return choices?.length === 1 ? { variant: choices[0].id } : {}
      }
    }
  const rotation = /^rotate (.+?) (another|by|to) ([+-]?\d+(?:\.\d+)?)\s*(?:degrees?|°)$/i.exec(text)
  if (rotation)
    return {
      verb: 'rotate',
      subject: rotation[1],
      values: (item) => ({ rotation: (/^to$/i.test(rotation[2]) ? 0 : item.rotation) + Number(rotation[3]) })
    }
  text = text.replace(/ along (?:the )?([xy])[- ]axis$/i, (_, axis) => (axis.toLowerCase() === 'x' ? ' right' : ' up'))
  const move =
    /^move (.+?) (?:by )?(\d+(?:\.\d+)?)\s*(?:m|metres?|meters?) (?:to (?:the )?)?(left|right|up|down)$/i.exec(text)
  if (move) {
    const direction = move[3].toLowerCase()
    const amount = Number(move[2]) * (direction === 'left' || direction === 'down' ? -1 : 1)
    return {
      verb: 'move',
      subject: move[1],
      values: (item) => ({
        x: item.x + (/left|right/.test(direction) ? amount : 0),
        y: item.y + (/up|down/.test(direction) ? amount : 0)
      })
    }
  }
  const resize = /^(increase|decrease) (its size|(?:the )?size of .+?) by (\d+(?:\.\d+)?)\s*(?:%|percent)$/i.exec(text)
  if (resize)
    return {
      verb: 'resize',
      subject: /^its size$/i.test(resize[2]) ? 'it' : resize[2].replace(/^(?:the )?size of /i, ''),
      values: (item) => ({
        scale: Number(
          (item.scale[0] * (1 + (Number(resize[3]) * (/^increase$/i.test(resize[1]) ? 1 : -1)) / 100)).toFixed(10)
        )
      })
    }
  const rename = /^(?:change its name|rename (.+?)) to (.+)$/i.exec(text)
  if (rename) return { verb: 'rename', subject: rename[1] ?? 'it', values: () => ({ name: rename[2].trim() }) }
}

export function editTargets(items: Item[], subject: string, catalog: CatalogItem[], focus?: string) {
  const label = subject.toLowerCase()
  if (label === 'it') return items.filter((i) => i.id === focus)
  const exact = items.filter((i) => i.id === label || i.name?.toLowerCase() === label)
  if (exact.length) return exact
  return items.filter(
    (i) =>
      i.catalogId === label ||
      catalogItem(i.catalogId)?.name.toLowerCase() === label ||
      catalog.some((c) => c.id === i.catalogId)
  )
}
