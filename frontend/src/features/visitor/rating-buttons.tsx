import {useState} from 'react';
import {ThumbsDown, ThumbsUp} from 'lucide-react';
import {errorMessage, rateVisitorAnswer, type Rating, type VisitorAddress} from '@/lib/api';
import {Button} from '@/ui/button';
import {toast} from '@/ui/toast';

/** "Was this helpful?" under an answer. The rating is sent at once, and a visitor can change it. */
export function RatingButtons({channel, answerId}: {channel: VisitorAddress; answerId: string}) {
  const [rating, setRating] = useState<Rating | null>(null);

  const rate = async (value: Rating) => {
    const previous = rating;
    setRating(value);
    try {
      await rateVisitorAnswer(channel, answerId, value);
    } catch (error) {
      setRating(previous);
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="flex items-center gap-0.5" role="group" aria-label="Was this answer helpful?">
      <Button variant="ghost" size="icon-sm" aria-label="Helpful" aria-pressed={rating === 'up'} onClick={() => void rate('up')} className={rating === 'up' ? 'text-primary' : undefined}>
        <ThumbsUp aria-hidden />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Not helpful" aria-pressed={rating === 'down'} onClick={() => void rate('down')} className={rating === 'down' ? 'text-danger' : undefined}>
        <ThumbsDown aria-hidden />
      </Button>
    </div>
  );
}
