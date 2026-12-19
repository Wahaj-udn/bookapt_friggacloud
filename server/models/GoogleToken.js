import mongoose from 'mongoose';

const googleTokenSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    tokens: { type: mongoose.Schema.Types.Mixed, required: true },
    email: { type: String, default: '' },
    name: { type: String, default: '' },
  },
  {
    timestamps: true,
    collection: 'google_tokens',
  }
);

export const GoogleToken = mongoose.model('GoogleToken', googleTokenSchema);
export default GoogleToken;

