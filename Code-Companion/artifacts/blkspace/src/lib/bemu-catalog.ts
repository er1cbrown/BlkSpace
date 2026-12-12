/** BEMU marketplace catalog (Black-owned goods + services). Demo/local-first. */

export type BemuCategory =
  | "fashion"
  | "beauty"
  | "tech"
  | "books"
  | "art"
  | "food"
  | "home"
  | "services"
  | "music";

export type BemuProduct = {
  id: string;
  title: string;
  seller: string;
  sellerHandle: string;
  category: BemuCategory;
  kind: "product" | "service" | "digital";
  priceWb: number;
  compareAtWb?: number;
  rating: number;
  reviews: number;
  tag: string;
  delivery: string;
  image: string;
  verified: boolean;
  blurb: string;
};

export const BEMU_CATEGORIES: { id: BemuCategory | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "fashion", label: "Fashion" },
  { id: "beauty", label: "Beauty" },
  { id: "tech", label: "Tech" },
  { id: "books", label: "Books" },
  { id: "art", label: "Art" },
  { id: "food", label: "Food" },
  { id: "services", label: "Services" },
  { id: "music", label: "Music" },
  { id: "home", label: "Home" },
];

export const BEMU_PRODUCTS: BemuProduct[] = [
  { id: "b1", title: "HBCU Varsity Hoodie", seller: "Yard Threads", sellerHandle: "yardthreads", category: "fashion", kind: "product", priceWb: 85, compareAtWb: 110, rating: 4.9, reviews: 128, tag: "drop", delivery: "3-5 days", image: "https://images.unsplash.com/photo-1556821840-3a63f95609a7?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "Heavyweight campus hoodie. Black-owned streetwear." },
  { id: "b2", title: "Shea Glow Skin Set", seller: "Melanin Care Co.", sellerHandle: "melanincare", category: "beauty", kind: "product", priceWb: 42, rating: 4.8, reviews: 94, tag: "bestseller", delivery: "2-4 days", image: "https://images.unsplash.com/photo-1556228578-0d85b1a4d571?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "Clean shea routine for everyday glow." },
  { id: "b3", title: "Wireless Studio Earbuds", seller: "BlkTech Labs", sellerHandle: "blktech", category: "tech", kind: "product", priceWb: 120, compareAtWb: 150, rating: 4.7, reviews: 56, tag: "tech", delivery: "3-6 days", image: "https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "Low-latency earbuds for creators on the move." },
  { id: "b4", title: "Black Futures Book Bundle", seller: "Yard Bookshop", sellerHandle: "yardbooks", category: "books", kind: "product", priceWb: 35, rating: 5.0, reviews: 41, tag: "learn", delivery: "2-5 days", image: "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "Three must-read titles from Black authors." },
  { id: "b5", title: "Custom Logo + Brand Kit", seller: "Studio Nova", sellerHandle: "studionova", category: "services", kind: "service", priceWb: 150, rating: 4.9, reviews: 33, tag: "service", delivery: "3-7 day turnaround", image: "https://images.unsplash.com/photo-1626785774573-4b799315345d?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "Logo, color system, and social templates for your brand." },
  { id: "b6", title: "Campus Event DJ Set", seller: "DJ Maroon", sellerHandle: "djmaroon", category: "music", kind: "service", priceWb: 200, rating: 5.0, reviews: 22, tag: "booking", delivery: "Book by date", image: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "Homecoming, set day, private events. Yard-tested." },
  { id: "b7", title: "Afro-Futurist Print", seller: "Galerie 44", sellerHandle: "galerie44", category: "art", kind: "digital", priceWb: 28, rating: 4.8, reviews: 19, tag: "digital", delivery: "Instant download", image: "https://images.unsplash.com/photo-1541961017774-22349e4a1262?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "High-res print for dorm, studio, or phone wallpaper." },
  { id: "b8", title: "Braids / Locs Booking", seller: "Crown & Co.", sellerHandle: "crownco", category: "services", kind: "service", priceWb: 65, rating: 4.9, reviews: 77, tag: "local", delivery: "Choose slot", image: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "Protective styles by verified local stylists." },
  { id: "b9", title: "Small-Batch Hot Sauce", seller: "Uncle Ray's", sellerHandle: "unclerays", category: "food", kind: "product", priceWb: 18, rating: 4.7, reviews: 63, tag: "food", delivery: "3-5 days", image: "https://images.unsplash.com/photo-1472476443507-c7a5948772fc?w=800&q=80&auto=format&fit=crop", verified: true, blurb: "Small batch, big heat. Black-owned kitchen." },
];

export function getBemuProduct(id: string) {
  return BEMU_PRODUCTS.find((p) => p.id === id);
}
