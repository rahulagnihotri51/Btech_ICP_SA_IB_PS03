import mongoose from 'mongoose';

export const TEXT_MODES = ['QUOTE', 'CODE', 'HINGLISH', 'NUMBERS'];

const resultSchema = new mongoose.Schema(
  {
    raceId: {
      type: String,
      required: [true, 'raceId is required'],
      trim: true,
    },
    roomId: {
      type: String,
      trim: true,
      default: null,
    },
    textId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Text',
      default: null,
    },
    text: {
      type: String,
      default: null,
    },
    userId: {
      type: String,
      required: [true, 'userId is required'],
      trim: true,
    },
    name: {
      type: String,
      required: [true, 'name is required'],
      trim: true,
      maxlength: 40,
    },
    mode: {
      type: String,
      enum: TEXT_MODES,
      default: 'QUOTE',
    },
    place: {
      type: Number,
      min: 1,
      default: null,
    },
    netWpm: {
      type: Number,
      required: true,
      min: [0, 'netWpm cannot be negative'],
    },
    grossWpm: {
      type: Number,
      default: 0,
      min: [0, 'grossWpm cannot be negative'],
    },
    acc: {
      type: Number,
      required: true,
      min: [0, 'acc cannot be below 0'],
      max: [100, 'acc cannot exceed 100'],
    },
    timeMs: {
      type: Number,
      required: true,
      min: [0, 'timeMs cannot be negative'],
    },
    done: {
      type: Boolean,
      default: true,
    },
    dnf: {
      type: Boolean,
      default: false,
    },
    flagged: {
      type: Boolean,
      default: false,
    },
    reasons: {
      type: [String],
      default: [],
    },
    isPractice: {
      type: Boolean,
      default: false,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        return ret;
      },
    },
  },
);

resultSchema.index({ raceId: 1, userId: 1 }, { unique: true });
resultSchema.index({ mode: 1, createdAt: -1, netWpm: -1 });
resultSchema.index({ userId: 1, createdAt: -1 });

export const Result = mongoose.models.Result || mongoose.model('Result', resultSchema);
export default Result;
