import { create } from 'zustand'
import { Modal } from '../components/Dialogs'
import * as I from '../components/Icons'

/** A larger look at an image. */
const usePreview = create<{ src: string; alt: string } | { src: null; alt: '' }>(() => ({ src: null, alt: '' }))

export const openPreview = (src: string, alt: string) => usePreview.setState({ src, alt })

export function PreviewHost() {
  const { src, alt } = usePreview()
  if (!src) return null
  const close = () => usePreview.setState({ src: null, alt: '' })
  return (
    <Modal label={alt || 'Image'} onClose={close} className="lightbox">
      <button className="icon-btn lightbox-close" aria-label="Close" onClick={close}>
        <I.Close size={18} />
      </button>
      <img src={src} alt={alt} onClick={close} />
      {alt && <p>{alt}</p>}
    </Modal>
  )
}
