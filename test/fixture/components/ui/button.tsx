import { cva } from "class-variance-authority";

const buttonVariants = cva("inline-flex items-center", {
  variants: {
    variant: {
      default: "bg-primary text-white",
      outline: "border",
    },
    size: {
      sm: "h-8",
      lg: "h-11",
    },
  },
  defaultVariants: { variant: "default", size: "sm" },
});

// The one button. Use variant="outline" for secondary actions.
export function Button(props: { variant?: "default" | "outline" }) {
  return <button className={buttonVariants(props)} />;
}
