import { drawWithPen } from "./penLine";
import { INK } from "./shapes";

/** A line of the drawing, or a shape coloured in. `still`: it's drawn around its own (0, 0), apart from the face */
export function Pen(props: {
  d: string;
  width: number;
  fill?: string;
  ink?: string;
  still?: boolean;
}) {
  const { shape, ink } = drawWithPen(props.d, props.width, props.still ?? false);
  return (
    <>
      {props.fill && <path d={shape} fill={props.fill} />}
      <path d={ink} fill={props.ink ?? INK} />
    </>
  );
}
