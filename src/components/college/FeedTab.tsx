import { useEffect, useState, useRef, type FormEvent } from 'react';
import { useApp } from '../../context/AppContext';
import type { Post, Comment } from '../../data/types';
import { postService } from '../../services/postService';

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function FeedTab({ collegeId }: { collegeId: string }) {
  const { addCollegePost, likePost, unlikePost, likedPosts, addComment, userProfile, showToast } =
    useApp();

  const [serverPosts, setServerPosts] = useState<Post[]>([]);
  const [isLoadingPosts, setIsLoadingPosts] = useState(true);
  const [loadError, setLoadError] = useState('');
  const allPosts = serverPosts;

  const [postText, setPostText] = useState('');
  const [postTag, setPostTag] = useState('Campus Update');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [postError, setPostError] = useState('');
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [expandedComments, setExpandedComments] = useState<Set<string>>(new Set());
  const [loadedComments, setLoadedComments] = useState<Record<string, Comment[]>>({});
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    if (!collegeId) {
      setServerPosts([]);
      setLoadError('Join a college to view its campus feed.');
      setIsLoadingPosts(false);
      return () => {
        active = false;
      };
    }

    setIsLoadingPosts(true);
    setLoadError('');
    postService.getHomeFeed({ collegeId, limit: 30 })
      .then(posts => {
        if (active) setServerPosts(posts);
      })
      .catch(error => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Unable to load campus posts.');
      })
      .finally(() => {
        if (active) setIsLoadingPosts(false);
      });

    return () => {
      active = false;
    };
  }, [collegeId]);

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!postText.trim()) {
      setPostError('Post content cannot be empty.');
      inputRef.current?.focus();
      return;
    }
    setPostError('');
    setIsSubmitting(true);

    const newPost: Post = {
      id: '',
      authorId: userProfile.username,
      authorName: userProfile.name,
      authorAvatar: userProfile.avatar,
      authorMajor: userProfile.college,
      collegeId,
      content: postText.trim(),
      tag: postTag,
      likes: 0,
      liked: false,
      commentsCount: 0,
      createdAt: new Date().toISOString(),
    };

    try {
      const saved = await addCollegePost(collegeId, newPost);
      if (saved) {
        setPostText('');
        try {
          setServerPosts(await postService.getHomeFeed({ collegeId, limit: 30 }));
        } catch (error) {
          setLoadError(error instanceof Error ? error.message : 'Post was saved, but the feed could not be refreshed.');
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLike = async (post: Post) => {
    if (likedPosts.has(post.id)) {
      await unlikePost(post.id);
    } else {
      await likePost(post.id);
    }

    try {
      setServerPosts(await postService.getHomeFeed({ collegeId, limit: 30 }));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to refresh post reactions.');
    }
  };

  const toggleComments = async (postId: string) => {
    if (expandedComments.has(postId)) {
      setExpandedComments(prev => {
        const next = new Set(prev);
        next.delete(postId);
        return next;
      });
      return;
    }

    if (loadedComments[postId] === undefined) {
      try {
        const loaded = await postService.getPostComments(postId);
        setLoadedComments(prev => ({ ...prev, [postId]: loaded }));
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Unable to load comments.', 'error');
        return;
      }
    }

    setExpandedComments(prev => new Set(prev).add(postId));
  };

  const handleAddComment = async (postId: string) => {
    const text = commentInputs[postId]?.trim();
    if (!text) return;

    const comment: Comment = {
      id: `comment-${Date.now()}`,
      postId,
      authorId: userProfile.username,
      authorName: userProfile.name,
      authorAvatar: userProfile.avatar,
      text,
      createdAt: new Date().toISOString(),
    };

    if (await addComment(postId, comment)) {
      setCommentInputs(prev => ({ ...prev, [postId]: '' }));
      try {
        const savedComments = await postService.getPostComments(postId);
        setLoadedComments(prev => ({ ...prev, [postId]: savedComments }));
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Comment was saved, but comments could not be refreshed.', 'error');
      }
    }
  };

  return (
    <div className="flex-1 flex flex-col gap-lg max-w-[700px]">
      {/* Create Post */}
      <form
        onSubmit={handleCreatePost}
        className="bg-surface rounded-xl border border-outline-variant p-md flex flex-col gap-md"
      >
        <div className="flex gap-md items-start">
          <img
            alt="You"
            className="w-10 h-10 rounded-full object-cover border border-outline-variant shrink-0"
            src={userProfile.avatar}
          />
          <textarea
            ref={inputRef}
            value={postText}
            onChange={e => {
              setPostText(e.target.value);
              if (postError) setPostError('');
            }}
            className="flex-1 bg-transparent border-none resize-none text-body-md text-on-surface placeholder:text-on-surface-variant focus:ring-0 focus:outline-none min-h-[60px]"
            placeholder="Share campus news or updates..."
            rows={2}
          />
          <button
            onClick={() => showToast('Image upload feature coming soon! You can post text updates.', 'info')}
            className="p-sm text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
            type="button"
            aria-label="Add image"
          >
            <span className="material-symbols-outlined" aria-hidden="true">image</span>
          </button>
        </div>

        {postError && (
          <p className="text-error font-label-sm text-[12px] ml-14">{postError}</p>
        )}

        <div className="flex items-center justify-between border-t border-outline-variant/50 pt-sm">
          <select
            value={postTag}
            onChange={e => setPostTag(e.target.value)}
            className="bg-surface-container-low border border-outline-variant rounded-full px-md py-xs font-label-sm text-label-sm text-on-surface focus:outline-none focus:border-primary"
          >
            <option>Campus Update</option>
            <option>Academics</option>
            <option>Events</option>
            <option>Lost & Found</option>
            <option>Announcement</option>
            <option>Question</option>
          </select>

          <button
            type="submit"
            disabled={isSubmitting || !postText.trim()}
            className="bg-primary text-on-primary px-lg py-xs rounded-full font-label-md hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-xs cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <span className="material-symbols-outlined text-[16px] animate-spin" aria-hidden="true">progress_activity</span>
                Posting...
              </>
            ) : (
              'Post'
            )}
          </button>
        </div>
      </form>

      {/* Posts feed */}
      {loadError && <p role="alert" className="rounded-lg bg-error-container/30 p-md text-error">{loadError}</p>}
      {isLoadingPosts ? (
        <p className="py-xl text-center text-on-surface-variant">Loading campus posts...</p>
      ) : allPosts.map(post => {
        const isLiked = likedPosts.has(post.id) || post.liked;
        const postComments = loadedComments[post.id] ?? [];
        const showComments = expandedComments.has(post.id);
        const likeCount = post.likes;

        return (
          <article
            key={post.id}
            className="bg-surface rounded-xl border border-outline-variant p-md flex flex-col gap-md"
          >
            <div className="flex justify-between items-start">
              <div className="flex items-center gap-sm">
                {post.authorAvatar ? (
                  <img
                    alt={post.authorName}
                    className="w-10 h-10 rounded-full border border-outline-variant object-cover shrink-0"
                    src={post.authorAvatar}
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-surface-container-high border border-outline-variant flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-on-surface" aria-hidden="true">campaign</span>
                  </div>
                )}
                <div>
                  <h3 className="font-label-md text-label-md text-on-surface">{post.authorName}</h3>
                  <p className="font-label-sm text-label-sm text-on-surface-variant">
                    {post.authorMajor} • {timeAgo(post.createdAt)}
                  </p>
                </div>
              </div>
              <span className="px-sm py-base bg-surface-container-high rounded-full font-label-sm text-label-sm text-on-surface-variant border border-outline-variant">
                #{post.tag}
              </span>
            </div>

            <p className="font-body-md text-body-md text-on-surface">{post.content}</p>

            <div className="h-px w-full bg-outline-variant" />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-lg">
                <button
                  onClick={() => handleLike(post)}
                  className={`flex items-center gap-base transition-colors group cursor-pointer ${
                    isLiked ? 'text-primary' : 'text-on-surface-variant hover:text-primary'
                  }`}
                >
                  <span
                    className="material-symbols-outlined group-hover:scale-110 transition-transform"
                    style={{ fontVariationSettings: isLiked ? '"FILL" 1' : '"FILL" 0' }}
                    aria-hidden="true"
                  >
                    favorite
                  </span>
                  <span className="font-label-md text-label-md">{likeCount}</span>
                </button>
                <button
                  onClick={() => toggleComments(post.id)}
                  className="flex items-center gap-base text-on-surface-variant hover:text-on-surface transition-colors group cursor-pointer"
                >
                  <span className="material-symbols-outlined group-hover:scale-110 transition-transform" aria-hidden="true">comment</span>
                  <span className="font-label-md text-label-md">
                    {Math.max(post.commentsCount, postComments.length)}
                  </span>
                </button>
              </div>
              <button
                onClick={() => {
                  try {
                    navigator.clipboard.writeText(`${window.location.origin}/college#post-${post.id}`);
                  } catch {}
                  showToast('Post link copied to clipboard!');
                }}
                className="text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                aria-label="Share post"
              >
                <span className="material-symbols-outlined" aria-hidden="true">share</span>
              </button>
            </div>

            {/* Comments */}
            {showComments && (
              <div className="flex flex-col gap-sm border-t border-outline-variant/30 pt-md">
                {postComments.map(comment => (
                  <div
                    key={comment.id}
                    className="flex gap-sm items-start bg-surface-container-low/50 p-sm rounded-lg border border-outline-variant/20"
                  >
                    <img
                      className="w-7 h-7 rounded-full object-cover border border-outline-variant shrink-0"
                      src={comment.authorAvatar}
                      alt={comment.authorName}
                    />
                    <div className="flex-1">
                      <div className="flex justify-between items-center mb-xs">
                        <span className="font-label-sm text-on-surface font-semibold">{comment.authorName}</span>
                        <span className="text-[10px] text-on-surface-variant">{timeAgo(comment.createdAt)}</span>
                      </div>
                      <p className="text-body-sm text-on-surface-variant leading-relaxed">{comment.text}</p>
                    </div>
                  </div>
                ))}
                <div className="flex gap-sm items-center mt-xs">
                  <img
                    className="w-7 h-7 rounded-full object-cover border border-outline-variant shrink-0"
                    src={userProfile.avatar}
                    alt="You"
                  />
                  <input
                    type="text"
                    placeholder="Add a comment..."
                    value={commentInputs[post.id] ?? ''}
                    onChange={e => setCommentInputs(prev => ({ ...prev, [post.id]: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleAddComment(post.id);
                    }}
                    className="flex-1 bg-surface-container-low border border-outline-variant rounded-lg px-md py-xs text-body-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary"
                  />
                  <button
                    onClick={() => handleAddComment(post.id)}
                    className="bg-primary-container text-on-primary-container px-md py-xs rounded-lg font-label-sm hover:bg-primary hover:text-on-primary transition-colors"
                  >
                    Reply
                  </button>
                </div>
              </div>
            )}
          </article>
        );
      })}

      {!isLoadingPosts && !loadError && allPosts.length === 0 && (
        <div className="text-center py-16 text-on-surface-variant">
          <span className="material-symbols-outlined text-4xl mb-4 block">dynamic_feed</span>
          <p className="font-body-md">No posts yet. Be the first to share!</p>
        </div>
      )}
    </div>
  );
}
